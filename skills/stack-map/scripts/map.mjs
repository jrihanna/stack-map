#!/usr/bin/env node
// Entry point. Keep this file in old-style syntax, so an outdated Node shows the message below, not a syntax error.
var major = parseInt(process.versions.node.split('.')[0], 10);
if (major < 18) {
  console.error('Error: NODE_TOO_OLD. Stack map needs Node.js 18 or later, and this is ' + process.versions.node + '.');
  process.exitCode = 1;
} else {
  import('./cli.mjs').catch(function (e) { console.error('Error: ' + e.message); process.exitCode = 1; });
}
