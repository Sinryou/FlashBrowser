// Class static initialization blocks (`static {}`), which Chromium 87
// predates: every block becomes a static field whose initializer runs the
// block body.

const acorn = require('acorn');

// A static field initializer runs at the same point in class definition order
// and already binds `this` to the class and permits `super` and private
// names, so the block body can run in an arrow IIFE assigned to a uniquely
// named field.
function transformStaticBlocks(source) {
  if (!/\bstatic\s*\{/.test(source)) return source;
  let ast;
  // Page scripts may use syntax of any year, so they are parsed with the
  // newest grammar acorn knows; a script acorn cannot parse is left alone.
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowHashBang: true
    });
  } catch (moduleError) {
    try {
      ast = acorn.parse(source, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        allowHashBang: true,
        allowReturnOutsideFunction: true
      });
    } catch (scriptError) {
      return source;
    }
  }
  const blocks = [];
  const stack = [ast];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'StaticBlock') {
      blocks.push(node);
      continue;
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end') continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child.type === 'string') stack.push(child);
        }
      } else if (value && typeof value.type === 'string') {
        stack.push(value);
      }
    }
  }
  if (blocks.length === 0) return source;
  blocks.sort((a, b) => b.start - a.start);
  let baseName = '__fbStaticBlock';
  while (source.indexOf(baseName) !== -1) baseName += '_';
  let result = source;
  let counter = 0;
  for (const block of blocks) {
    const open = source.indexOf('{', block.start);
    if (open === -1 || open >= block.end) continue;
    const body = source.slice(open + 1, block.end - 1);
    const replacement = 'static ' + baseName + counter + ' = (() => {' + body + '})();';
    result = result.slice(0, block.start) + replacement + result.slice(block.end);
    counter++;
  }
  return result;
}

module.exports = {
  transformStaticBlocks
};
