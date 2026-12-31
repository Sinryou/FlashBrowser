const { dialog } = require('electron');

// Asks the user to confirm an action that cannot be undone. options is the
// configuration of the message box, with the buttons [cancel, confirm] in that
// order, so that the confirming one is the second. Resolves to false when the
// user cancels, closes the box, or it could not be shown at all.
async function confirmDialog(window, options) {
  try {
    const { response } = await dialog.showMessageBox(window, options);
    return response === 1;
  } catch (error) {
    console.error('Failed to ask for confirmation:', error);
    return false;
  }
}

module.exports = {
  confirmDialog
};
