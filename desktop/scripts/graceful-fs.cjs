// Packing the Mac app signs it, and the signer looks into every file of the app at the same time. With more
// files in the app than macOS lets one process hold open (10,240, and the app has some 12,000 since Spanish),
// it stops with "EMFILE: too many open files". graceful-fs makes an open that finds no room wait its turn.
// build:mac loads this before electron-builder.
require('graceful-fs').gracefulify(require('fs'));
