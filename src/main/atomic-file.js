// Writing a file in place can leave a truncated file behind when the write is
// interrupted, so a file is written next to its target first and renamed over
// it: the rename replaces the target in one step on every platform. The name
// of the temporary file is unique per call, so the writers of one file never
// share it; it is removed again when anything fails, and the error is thrown.
// The folder of the file is made by the caller.

const fs = require('fs');

let temporaryFileCounter = 0;

function temporaryPathFor(filePath) {
  temporaryFileCounter++;
  return `${filePath}.${process.pid}.${Date.now()}.${temporaryFileCounter}.tmp`;
}

function removeFileIfExists(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    // Nothing is left to clean up.
  }
}

async function removeFileIfExistsAsync(filePath) {
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    // Nothing is left to clean up.
  }
}

// options are those of fs.writeFileSync().
function writeFileAtomic(filePath, data, options) {
  const tempPath = temporaryPathFor(filePath);
  try {
    fs.writeFileSync(tempPath, data, options);
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    removeFileIfExists(tempPath);
    throw error;
  }
}

function copyFileAtomic(sourcePath, filePath) {
  const tempPath = temporaryPathFor(filePath);
  try {
    fs.copyFileSync(sourcePath, tempPath, fs.constants.COPYFILE_EXCL);
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    removeFileIfExists(tempPath);
    throw error;
  }
}

// shouldCommit, if given, is called once the temporary file is written and
// right before the rename, with no await in between: when it returns false,
// a newer write has overtaken this one, the temporary file is removed and the
// target is left alone. Resolves to whether the file was written.
async function writeFileAtomicAsync(filePath, data, shouldCommit) {
  const tempPath = temporaryPathFor(filePath);
  try {
    await fs.promises.writeFile(tempPath, data);
    if (shouldCommit && !shouldCommit()) {
      await removeFileIfExistsAsync(tempPath);
      return false;
    }
    fs.renameSync(tempPath, filePath);
    return true;
  } catch (error) {
    await removeFileIfExistsAsync(tempPath);
    throw error;
  }
}

module.exports = {
  writeFileAtomic,
  writeFileAtomicAsync,
  copyFileAtomic
};
