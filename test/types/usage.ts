import postcss = require('postcss');
import webpack = require('webpack');
import PostCssPipelineWebpackPlugin = require('../..');

const processor = postcss([]);

export const config: webpack.Configuration = {
  plugins: [
    new PostCssPipelineWebpackPlugin({ processor }),
    new PostCssPipelineWebpackPlugin({
      processor,
      predicate: name => /main/.test(name),
      transformName: name => 'critical-' + name,
      prefix: 'critical',
      suffix: null,
      map: { inline: false }
    })
  ]
};

// @ts-expect-error the processor is required
new PostCssPipelineWebpackPlugin({});

// @ts-expect-error unknown options are rejected
new PostCssPipelineWebpackPlugin({ processor, sufix: 'min' });
