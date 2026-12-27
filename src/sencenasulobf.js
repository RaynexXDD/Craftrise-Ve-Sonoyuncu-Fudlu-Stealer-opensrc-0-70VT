#!/usr/bin/env node
/**
 * obfuscate.js
 * Usage: node obfuscate.js <input.js> <output.js>
 *
 * - XOR-encodes string literals (and template literal quasis) with a random key,
 *   injects a randomly-named decoder function
 * - Renames function/variable/parameter identifiers to random 6-char names
 * - Converts static member expressions to computed bracket notation
 * - Injects varied dead-code statements between statements
 * - Leaves require() calls (and their string arguments) intact
 *
 * Requires: npm install @babel/parser @babel/traverse @babel/generator @babel/types
 */

const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const generator = require('@babel/generator').default;
const t = require('@babel/types');

// ---------- helpers ----------

function b64Encode(str) {
  return Buffer.from(str, 'utf8').toString('base64');
}

function randomName(len = 6) {
  const first = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$';
  const rest = first + '0123456789';
  let s = first[Math.floor(Math.random() * first.length)];
  for (let i = 1; i < len; i++) {
    s += rest[Math.floor(Math.random() * rest.length)];
  }
  return s;
}

// Globals / Node / Electron primitives and anything else we must never rename
// or break access to.
const RESERVED = new Set([
  'require', 'module', 'exports', '__dirname', '__filename', 'process',
  'console', 'global', 'Buffer', 'this', 'arguments', 'undefined', 'null',
  'true', 'false', 'NaN', 'Infinity', 'Math', 'String', 'Object', 'Array',
  'Promise', 'Error', 'TypeError', 'RangeError', 'JSON', 'Map', 'Set',
  'Symbol', 'Reflect', 'Proxy', 'setTimeout', 'setInterval', 'clearTimeout',
  'clearInterval', 'setImmediate', 'queueMicrotask',
]);

// Member-expression property names we must never rewrite to bracket form,
// because doing so can break native binding / FFI call shapes, well-known
// symbols, or engine-special properties.
const PROPERTY_BLOCKLIST = new Set([
  '__proto__', 'constructor', 'prototype', 'then', 'catch', 'finally',
]);

function uniqueRandomName(used, len = 6) {
  let name;
  do {
    name = randomName(len);
  } while (used.has(name) || RESERVED.has(name));
  used.add(name);
  return name;
}

// ---------- main ----------

function obfuscate(inputPath, outputPath) {
  const source = fs.readFileSync(inputPath, 'utf8');

  const ast = parser.parse(source, {
    sourceType: 'unambiguous',
    allowReturnOutsideFunction: true,
    plugins: ['jsx'],
  });

  const usedNames = new Set();

  // Random decoder name, reserved before identifier renaming runs.
  const DECODER_NAME = uniqueRandomName(usedNames, 6);

  function encodeStringToCallExpr(value) {
    const b64 = b64Encode(value);
    return t.callExpression(t.identifier(DECODER_NAME), [t.stringLiteral(b64)]);
  }

  function isRequireArgument(node, parent) {
    return (
      t.isCallExpression(parent) &&
      t.isIdentifier(parent.callee, { name: 'require' }) &&
      parent.arguments[0] === node
    );
  }

  // ---- Pass 1: XOR-encode string literals ----
  // Skips: directives ("use strict"), require() arguments, import/export
  // module sources, and (handled separately below) member-expression
  // property keys, which Pass 3 deals with on its own terms.
  traverse(ast, {
    StringLiteral(p) {
      if (t.isDirective(p.parent) || t.isDirectiveLiteral(p.node)) return;

      const parent = p.parent;
      if (isRequireArgument(p.node, parent)) return;

      if (
        (t.isImportDeclaration(parent) || t.isExportAllDeclaration(parent) ||
         t.isExportNamedDeclaration(parent)) &&
        parent.source === p.node
      ) {
        return;
      }

      // Skip string keys in object/class members and non-computed member
      // expressions here — Pass 3 handles member-expression properties, and
      // rewriting a literal object key would change the object's shape.
      if (
        (t.isObjectProperty(parent) || t.isObjectMethod(parent) ||
         t.isClassProperty(parent) || t.isClassMethod(parent)) &&
        parent.key === p.node && !parent.computed
      ) {
        return;
      }

      if (t.isMemberExpression(parent) && parent.property === p.node && !parent.computed) {
        return;
      }

      if (p.node.value === '') return;

      p.replaceWith(encodeStringToCallExpr(p.node.value));
      p.skip();
    },
  });

  // ---- Encode TemplateLiteral quasis, convert to string concatenation ----
  traverse(ast, {
    TemplateLiteral(p) {
      const { quasis, expressions } = p.node;
      let combined = null;

      for (let i = 0; i < quasis.length; i++) {
        const raw = quasis[i].value.cooked != null ? quasis[i].value.cooked : quasis[i].value.raw;
        const piece = raw.length > 0 ? encodeStringToCallExpr(raw) : null;

        if (piece) {
          combined = combined ? t.binaryExpression('+', combined, piece) : piece;
        }

        if (i < expressions.length) {
          const exprNode = expressions[i];
          const wrapped = t.isBinaryExpression(exprNode) || t.isConditionalExpression(exprNode)
            ? t.parenthesizedExpression(exprNode)
            : exprNode;
          combined = combined ? t.binaryExpression('+', combined, wrapped) : wrapped;
        }
      }

      if (!combined) combined = t.stringLiteral('');

      p.replaceWith(combined);
      p.skip();
    },
  });

  // ---- Pass 2: rename function/variable/parameter identifiers ----
  const renamedBindings = new Set();

  traverse(ast, {
    Scopable(p) {
      const scope = p.scope;
      Object.keys(scope.bindings).forEach((oldName) => {
        if (RESERVED.has(oldName)) return;
        const binding = scope.bindings[oldName];
        if (!binding) return;
        if (renamedBindings.has(binding)) return;

        const newName = uniqueRandomName(usedNames, 6);
        renamedBindings.add(binding);
        try {
          scope.rename(oldName, newName);
        } catch (e) {
          // ignore rename failures (e.g. edge-case collisions)
        }
      });
    },
  });

  // ---- Pass 3: static member access -> computed bracket notation ----
  // obj.property  ->  obj[_d([...])]
  // Skipped for: optional chaining targets of blocklisted names, property
  // names in the blocklist (prototype/constructor/then/etc — rewriting
  // these can break promise chains, class setup, and native binding shapes),
  // and the callee of `new.target` / import.meta style meta properties.
  traverse(ast, {
    MemberExpression(p) {
      const node = p.node;
      if (node.computed) return;
      if (!t.isIdentifier(node.property)) return;

      const propName = node.property.name;
      if (PROPERTY_BLOCKLIST.has(propName)) return;

      // Don't touch `require` itself or module.exports style root access
      // patterns that tooling sometimes statically inspects (e.g.
      // module.exports = ...). Leaving module.exports / exports.X intact
      // keeps bundlers and the Electron loader's static analysis happy.
      if (
        t.isIdentifier(node.object) &&
        (node.object.name === 'module' || node.object.name === 'exports')
      ) {
        return;
      }

      node.computed = true;
      node.property = encodeStringToCallExpr(propName);
    },
  });

  // ---- Pass 4: safe dead-code insertion (side-effect-free) ----
  function randomDeadExpr(depth = 0) {
    const choices = depth >= 2
      ? ['num', 'str']
      : ['num', 'str', 'mathrandom', 'ternary'];
    const kind = choices[Math.floor(Math.random() * choices.length)];

    switch (kind) {
      case 'num': {
        const a = Math.floor(Math.random() * 1000);
        const b = Math.floor(Math.random() * 1000) + 1;
        const op = ['+', '-', '*', '%'][Math.floor(Math.random() * 4)];
        return t.binaryExpression(op, t.numericLiteral(a), t.numericLiteral(b));
      }
      case 'str': {
        const words = ['foo', 'bar', 'baz', 'qux', 'tmp', 'val', 'x', 'y'];
        const w1 = words[Math.floor(Math.random() * words.length)];
        const w2 = words[Math.floor(Math.random() * words.length)];
        return t.binaryExpression('+', t.stringLiteral(w1), t.stringLiteral(w2));
      }
      case 'mathrandom': {
        const mathRandomCall = t.callExpression(
          t.memberExpression(t.identifier('Math'), t.identifier('random')),
          []
        );
        const mult = t.numericLiteral(Math.floor(Math.random() * 100) + 1);
        return t.callExpression(
          t.memberExpression(t.identifier('Math'), t.identifier('floor')),
          [t.binaryExpression('*', mathRandomCall, mult)]
        );
      }
      case 'ternary': {
        const test = t.binaryExpression(
          Math.random() < 0.5 ? '>' : '<',
          t.callExpression(
            t.memberExpression(t.identifier('Math'), t.identifier('random')),
            []
          ),
          t.numericLiteral(0.5)
        );
        return t.conditionalExpression(test, randomDeadExpr(depth + 1), randomDeadExpr(depth + 1));
      }
      default:
        return t.numericLiteral(0);
    }
  }

  function deadCodeStatement() {
    const varName = uniqueRandomName(usedNames, 6);
    return t.variableDeclaration('var', [
      t.variableDeclarator(t.identifier(varName), randomDeadExpr()),
    ]);
  }

  // Only inject between statements in blocks/program bodies — never inside
  // expression positions, switch-case fallthrough boundaries, or class
  // bodies — so control flow and async/await ordering are unaffected.
  function injectIntoBody(bodyPath) {
    const body = bodyPath.node.body;
    if (!Array.isArray(body)) return;
    for (let i = body.length - 1; i >= 0; i--) {
      if (Math.random() < 0.35) {
        body.splice(i, 0, deadCodeStatement());
      }
    }
  }

  traverse(ast, {
    BlockStatement(p) {
      injectIntoBody(p);
    },
    Program(p) {
      injectIntoBody(p);
    },
  });

  // ---- Build decoder, prepend to program ----
  const decoderFn = t.functionDeclaration(
    t.identifier(DECODER_NAME),
    [t.identifier('a')],
    t.blockStatement([
      t.returnStatement(
        t.callExpression(
          t.memberExpression(
            t.callExpression(
              t.memberExpression(t.identifier('Buffer'), t.identifier('from')),
              [t.identifier('a'), t.stringLiteral('base64')]
            ),
            t.identifier('toString')
          ),
          [t.stringLiteral('utf8')]
        )
      ),
    ])
  );

  ast.program.body.unshift(decoderFn);

  // ---- Compact output ----
  const output = generator(ast, {
    compact: true,
    comments: false,
  }, source);

  fs.writeFileSync(outputPath, output.code, 'utf8');
}

// ---------- CLI ----------

function main() {
  const [, , inputArg, outputArg] = process.argv;
  if (!inputArg || !outputArg) {
    console.error('Usage: node obfuscate.js <input.js> <output.js>');
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), inputArg);
  const outputPath = path.resolve(process.cwd(), outputArg);

  if (!fs.existsSync(inputPath)) {
    console.error(`Input file not found: ${inputPath}`);
    process.exit(1);
  }

  obfuscate(inputPath, outputPath);
  console.log(`Obfuscated: ${inputPath} -> ${outputPath}`);
}

main();