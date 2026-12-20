// Records ad.html into docs/readme/sorty-ad.gif, and banner.html into
// docs/readme/banner.png. Needs puppeteer-core (npm i puppeteer-core), Edge
// and ffmpeg.
//
//   node render.cjs gif            the looping ad
//   node render.cjs stills 0 3 9   a few frames of the ad, for checking
//   node render.cjs banner         the banner image
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const HERE = __dirname;
const OUT = path.join(HERE, "..");
const FPS = 15;
const WIDTH = 800; // GitHub shows README images up to about 880 wide

(async () => {
  const [mode, ...rest] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ["--allow-file-access-from-files"] });
  const page = await browser.newPage();

  if (mode === "banner") {
    await page.setViewport({ width: 1280, height: 640, deviceScaleFactor: 2 });
    await page.goto("file:///" + path.join(HERE, "banner.html").replace(/\\/g, "/"), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(OUT, "banner.png") });
    console.log("banner.png");
    await browser.close();
    return;
  }

  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.goto("file:///" + path.join(HERE, "ad.html").replace(/\\/g, "/") + "?render=manual", { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const duration = await page.evaluate(() => window.DURATION);

  if (mode === "stills") {
    for (const s of rest) {
      await page.evaluate((t) => window.render(t), Number(s));
      await page.screenshot({ path: path.join(HERE, `still-${s}.jpg`), type: "jpeg", quality: 85 });
      console.log(`still-${s}.jpg`);
    }
    await browser.close();
    return;
  }

  // The whole loop, frame by frame.
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "sorty-ad-"));
  const frames = Math.round(duration * FPS);
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(tmp, `f${String(i).padStart(4, "0")}.png`) });
  }
  await browser.close();
  const input = path.join(tmp, "f%04d.png");
  const palette = path.join(tmp, "palette.png");
  const scale = `fps=${FPS},scale=${WIDTH}:-1:flags=lanczos`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", input, "-vf", `${scale},palettegen=stats_mode=diff:max_colors=160`, palette]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", input, "-i", palette, "-lavfi", `${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", path.join(OUT, "sorty-ad.gif")]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`sorty-ad.gif: ${frames} frames, ${(fs.statSync(path.join(OUT, "sorty-ad.gif")).size / 1e6).toFixed(1)} MB`);
})();
