const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');
const manifestPath = path.join(distDir, 'asset-manifest.json');
const targetFolders = ['css', 'js'];

function getAllFiles(dirPath) {
    const dirEntries = fs.readdirSync(dirPath, { withFileTypes: true });
    const files = [];

    for (const entry of dirEntries) {
        const absolutePath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
            files.push(...getAllFiles(absolutePath));
            continue;
        }

        files.push(absolutePath);
    }

    return files;
}

function toPosixPath(filePath) {
    return filePath.split(path.sep).join('/');
}

function ensureCleanDir(dirPath) {
    fs.rmSync(dirPath, { recursive: true, force: true });
    fs.mkdirSync(dirPath, { recursive: true });
}


function run() {
    ensureCleanDir(distDir);

    const manifest = {};
    let totalHashed = 0;

    for (const folderName of targetFolders) {
        const sourceRoot = path.join(publicDir, folderName);

        if (!fs.existsSync(sourceRoot)) {
            continue;
        }

        const allFiles = getAllFiles(sourceRoot).filter((filePath) => {
            return /\.(css|js)$/i.test(filePath);
        });

        for (const sourceFilePath of allFiles) {
            const fileBuffer = fs.readFileSync(sourceFilePath);
            const hash = crypto.createHash('md5').update(fileBuffer).digest('hex').slice(0, 10);

            const relativeFromPublic = toPosixPath(path.relative(publicDir, sourceFilePath));
            const parsed = path.parse(relativeFromPublic);
            const hashedFileName = `${parsed.name}.${hash}${parsed.ext}`;
            const hashedRelativePath = parsed.dir ? `${parsed.dir}/${hashedFileName}` : hashedFileName;

            const outputFilePath = path.join(distDir, hashedRelativePath);
            fs.mkdirSync(path.dirname(outputFilePath), { recursive: true });
            fs.copyFileSync(sourceFilePath, outputFilePath);

            manifest[`/${relativeFromPublic}`] = `/dist/${hashedRelativePath}`;
            totalHashed += 1;
        }
    }

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`Hashed ${totalHashed} assets to dist and wrote ${manifestPath}`);
}

try {
    run();
} catch (error) {
    console.log('Error occurred while hashing assets:');
    console.error(`[ASSET_BUILD_ERROR] ${error.message}`);
    if (error.stack) {
        console.error(error.stack);
    }
    process.exitCode = 1;
}
