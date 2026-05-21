import { access, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const outDir = path.resolve('assets');
await mkdir(outDir, { recursive: true });

const heartPath = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';

function iconSvg({ background = true, foreground = '#FFFFFF', showHeart = true } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF7A5C"/>
      <stop offset="0.52" stop-color="#FF8FA3"/>
      <stop offset="1" stop-color="#F8C76A"/>
    </linearGradient>
  </defs>
  ${background ? '<rect width="1024" height="1024" rx="220" fill="url(#bg)"/><circle cx="208" cy="180" r="132" fill="#FFFFFF" opacity="0.16"/><circle cx="822" cy="796" r="180" fill="#6E2A4F" opacity="0.10"/>' : ''}
  ${showHeart ? `<g transform="translate(56 44) scale(38)">
    <path d="${heartPath}" fill="${foreground}"/>
  </g>` : ''}
</svg>`;
}

function adaptiveBackgroundSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF7A5C"/>
      <stop offset="0.52" stop-color="#FF8FA3"/>
      <stop offset="1" stop-color="#F8C76A"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <circle cx="208" cy="180" r="132" fill="#FFFFFF" opacity="0.16"/>
  <circle cx="822" cy="796" r="180" fill="#6E2A4F" opacity="0.10"/>
</svg>`;
}

function splashSvg({ dark = false } = {}) {
  const bg = dark ? '#3F1D38' : '#FFF6EC';
  const square = dark ? '#FF8FA3' : '#FF7A5C';
  const accent = dark ? '#F8C76A' : '#FF8FA3';
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732">
  <rect width="2732" height="2732" fill="${bg}"/>
  <circle cx="602" cy="526" r="380" fill="${accent}" opacity="0.16"/>
  <circle cx="2220" cy="2190" r="460" fill="${accent}" opacity="0.14"/>
  <rect x="1056" y="1036" width="620" height="620" rx="152" fill="${square}"/>
  <g transform="translate(1036 980) scale(25)">
    <path d="${heartPath}" fill="#FFFFFF"/>
  </g>
</svg>`;
}

async function writePng(name, svg, size) {
  await sharp(Buffer.from(svg))
    .resize(size, size)
    .png()
    .toFile(path.join(outDir, name));
}

await writePng('icon-only.png', iconSvg(), 1024);
await writePng('icon-foreground.png', iconSvg({ background: false }), 1024);
await writePng('icon-background.png', adaptiveBackgroundSvg(), 1024);
await writePng('splash.png', splashSvg(), 2732);
await writePng('splash-dark.png', splashSvg({ dark: true }), 2732);

const source = {
  icon: path.join(outDir, 'icon-only.png'),
  iconForeground: path.join(outDir, 'icon-foreground.png'),
  iconBackground: path.join(outDir, 'icon-background.png'),
  splash: path.join(outDir, 'splash.png'),
  splashDark: path.join(outDir, 'splash-dark.png'),
};

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function resizeToFile(input, output, width, height = width) {
  await mkdir(path.dirname(output), { recursive: true });
  await sharp(input)
    .resize(width, height, { fit: 'cover', position: 'center' })
    .png()
    .toFile(output);
}

async function roundedIcon(input, output, size) {
  const mask = Buffer.from(`<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);
  await mkdir(path.dirname(output), { recursive: true });
  await sharp(input)
    .resize(size, size, { fit: 'cover', position: 'center' })
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toFile(output);
}

async function removeMatching(dir, pattern) {
  if (!(await exists(dir))) return;
  const names = await readdir(dir);
  await Promise.all(names
    .filter(name => pattern.test(name))
    .map(name => unlink(path.join(dir, name))));
}

async function generateAndroidAssets() {
  const resDir = path.resolve('android/app/src/main/res');
  if (!(await exists(resDir))) {
    console.warn('Android project not found; skipping Android assets.');
    return;
  }

  const iconSizes = {
    ldpi: 36,
    mdpi: 48,
    hdpi: 72,
    xhdpi: 96,
    xxhdpi: 144,
    xxxhdpi: 192,
  };

  for (const [density, size] of Object.entries(iconSizes)) {
    const dir = path.join(resDir, `mipmap-${density}`);
    await resizeToFile(source.icon, path.join(dir, 'ic_launcher.png'), size);
    await roundedIcon(source.icon, path.join(dir, 'ic_launcher_round.png'), size);
    await resizeToFile(source.iconForeground, path.join(dir, 'ic_launcher_foreground.png'), size);
    await resizeToFile(source.iconBackground, path.join(dir, 'ic_launcher_background.png'), size);
  }

  const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background>
        <item android:drawable="@mipmap/ic_launcher_background" />
    </background>
    <foreground>
        <inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="16.7%" />
    </foreground>
</adaptive-icon>`;
  const adaptiveDir = path.join(resDir, 'mipmap-anydpi-v26');
  await mkdir(adaptiveDir, { recursive: true });
  await writeFile(path.join(adaptiveDir, 'ic_launcher.xml'), adaptiveIcon);
  await writeFile(path.join(adaptiveDir, 'ic_launcher_round.xml'), adaptiveIcon);

  const splashSizes = [
    ['drawable', 320, 480],
    ['drawable-land-ldpi', 320, 240],
    ['drawable-land-mdpi', 480, 320],
    ['drawable-land-hdpi', 800, 480],
    ['drawable-land-xhdpi', 1280, 720],
    ['drawable-land-xxhdpi', 1600, 960],
    ['drawable-land-xxxhdpi', 1920, 1280],
    ['drawable-port-ldpi', 240, 320],
    ['drawable-port-mdpi', 320, 480],
    ['drawable-port-hdpi', 480, 800],
    ['drawable-port-xhdpi', 720, 1280],
    ['drawable-port-xxhdpi', 960, 1600],
    ['drawable-port-xxxhdpi', 1280, 1920],
  ];

  for (const [dirName, width, height] of splashSizes) {
    await resizeToFile(source.splash, path.join(resDir, dirName, 'splash.png'), width, height);
    const nightName = dirName === 'drawable'
      ? 'drawable-night'
      : dirName.replace('drawable-', 'drawable-').replace(/$/, '-night').replace('-night-night', '-night');
    const normalizedNight = dirName.startsWith('drawable-land')
      ? dirName.replace('drawable-land', 'drawable-land-night')
      : dirName.startsWith('drawable-port')
        ? dirName.replace('drawable-port', 'drawable-port-night')
        : nightName;
    await resizeToFile(source.splashDark, path.join(resDir, normalizedNight, 'splash.png'), width, height);
  }

  console.log('Generated Android launcher and splash assets.');
}

async function generateExpoAssets() {
  const expoAssetsDir = path.resolve('native/assets');
  if (!(await exists(path.resolve('native')))) {
    console.warn('Native Expo project not found; skipping Expo assets.');
    return;
  }

  await resizeToFile(source.icon, path.join(expoAssetsDir, 'icon.png'), 1024);
  await resizeToFile(source.iconBackground, path.join(expoAssetsDir, 'adaptive-icon.png'), 1024);
  await resizeToFile(source.splash, path.join(expoAssetsDir, 'splash.png'), 2732);

  console.log('Generated Expo source assets.');
}

async function generateIosAssets() {
  const assetDir = path.resolve('ios/App/App/Assets.xcassets');
  if (!(await exists(assetDir))) {
    console.warn('iOS project not found; skipping iOS assets.');
    return;
  }

  const iconDir = path.join(assetDir, 'AppIcon.appiconset');
  await resizeToFile(source.icon, path.join(iconDir, 'AppIcon-512@2x.png'), 1024);
  await writeFile(path.join(iconDir, 'Contents.json'), `${JSON.stringify({
    images: [
      {
        idiom: 'universal',
        size: '1024x1024',
        filename: 'AppIcon-512@2x.png',
        platform: 'ios',
      },
    ],
    info: {
      author: 'xcode',
      version: 1,
    },
  }, null, 2)}\n`);

  const splashDir = path.join(assetDir, 'Splash.imageset');
  await removeMatching(splashDir, /^splash-2732x2732.*\.png$/);
  const splashFiles = [
    ['Default@1x~universal~anyany.png', source.splash],
    ['Default@2x~universal~anyany.png', source.splash],
    ['Default@3x~universal~anyany.png', source.splash],
    ['Default@1x~universal~anyany-dark.png', source.splashDark],
    ['Default@2x~universal~anyany-dark.png', source.splashDark],
    ['Default@3x~universal~anyany-dark.png', source.splashDark],
  ];
  for (const [name, input] of splashFiles) {
    await resizeToFile(input, path.join(splashDir, name), 2732);
  }
  await writeFile(path.join(splashDir, 'Contents.json'), `${JSON.stringify({
    images: [
      { idiom: 'universal', filename: 'Default@1x~universal~anyany.png', scale: '1x' },
      { idiom: 'universal', filename: 'Default@2x~universal~anyany.png', scale: '2x' },
      { idiom: 'universal', filename: 'Default@3x~universal~anyany.png', scale: '3x' },
      { appearances: [{ appearance: 'luminosity', value: 'dark' }], idiom: 'universal', scale: '1x', filename: 'Default@1x~universal~anyany-dark.png' },
      { appearances: [{ appearance: 'luminosity', value: 'dark' }], idiom: 'universal', scale: '2x', filename: 'Default@2x~universal~anyany-dark.png' },
      { appearances: [{ appearance: 'luminosity', value: 'dark' }], idiom: 'universal', scale: '3x', filename: 'Default@3x~universal~anyany-dark.png' },
    ],
    info: {
      version: 1,
      author: 'xcode',
    },
  }, null, 2)}\n`);

  console.log('Generated iOS app icon and splash assets.');
}

console.log('Generated mobile source assets in assets/.');
await generateExpoAssets();
await generateAndroidAssets();
await generateIosAssets();
