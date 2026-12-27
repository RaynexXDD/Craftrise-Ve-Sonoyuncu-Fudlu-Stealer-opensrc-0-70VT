const fs = require("fs");
const path = require("path");

module.exports = async (context) => {
  const out = context.appOutDir;
  const remove = [
    "vk_swiftshader.dll", "vulkan-1.dll", "d3dcompiler_47.dll",
    "libEGL.dll", "libGLESv2.dll", "resources.pak",
    "chrome_100_percent.pak", "chrome_200_percent.pak", "snapshot_blob.bin",
    "vk_swiftshader_icd.json", "LICENSE", "LICENSES.chromium.html", "LICENSE.electron.txt",
  ];
  for (const name of remove) {
    const p = path.join(out, name);
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch (e) {}
    }
  }
  const loc = path.join(out, "locales");
  if (fs.existsSync(loc)) {
    for (const f of fs.readdirSync(loc)) {
      if (f !== "en-US.pak") {
        try {
          fs.unlinkSync(path.join(loc, f));
        } catch (e) {}
      }
    }
  }
  const el = path.join(out, "resources", "elevate.exe");
  if (fs.existsSync(el)) {
    try {
      fs.unlinkSync(el);
    } catch (e) {}
  }
};
