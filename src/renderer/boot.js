// The one script in the browser UI page. The Content Security Policy of
// browser.html lets it run because it is a file of the page's own; like the
// page, it has Node.js integration. All it does is set up the UI modules.
require('./lib/index.js');
