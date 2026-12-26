/**
 * Splits CSS by the comment markers:
 * `critical:start` ... `critical:end` marks a range,
 * `critical` marks the whole rule it is placed in.
 *
 * @param {Object} options
 * @param {'critical'|'rest'} options.output is the part of the styles to keep
 */
module.exports = ({ output }) => ({
  postcssPlugin: 'postcss-split-plugin',
  OnceExit(root) {
    const critical = new Set();
    const markers = [];
    let active = false;

    root.walk(node => {
      if (node.type === 'comment' && ['critical:start', 'critical:end'].includes(node.text)) {
        active = node.text === 'critical:start';
        markers.push(node);
      } else if (node.type === 'comment' && node.text === 'critical') {
        if (node.parent.type !== 'root') {
          node.parent.walk(child => {
            critical.add(child);
          });
        }
        markers.push(node);
      } else if (active && !node.nodes) {
        critical.add(node);
      }
    });

    markers.forEach(node => node.remove());

    const containers = [];

    root.walk(node => {
      if (node.nodes) {
        containers.push(node);
      } else if (critical.has(node) !== (output === 'critical')) {
        node.remove();
      }
    });

    // the deepest containers go first, so emptied parents are removed too
    containers.reverse().forEach(node => {
      node.raws.semicolon = true;

      if (node.nodes.length === 0) {
        node.remove();
      }
    });

    // the extracted styles are a new stylesheet, so lay them out evenly
    if (output === 'critical') {
      root.each((node, index) => {
        node.raws.before = index ? '\n\n' : '';
      });
      root.raws.after = '';
    }
  }
});

module.exports.postcss = true;
