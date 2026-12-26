const path = require('path');
const {
  Compilation,
  WebpackError,
  sources: {
    RawSource,
    SourceMapSource
  }
} = require('webpack');

const PLUGIN_NAME = 'PostCssPipelineWebpackPlugin';

const MASK = /\.css(\?.+)?$/;

function getTargetFileName(name, prefix, suffix) {
  // asset names use forward slashes on every platform
  const pathObject = path.posix.parse(name);

  return path.posix.format(Object.assign(pathObject, {
    base: null,
    name: (prefix ? prefix + '.' : '') + pathObject.name + (suffix ? '.' + suffix : '')
  }));
}

// The hash in the file name: the one added by an earlier pipeline, or the one added by webpack
function findNameHash(name, info) {
  if (info.pipelineHash) {
    return info.pipelineHash;
  }

  return [].concat(info.contenthash || [], info.chunkhash || [], info.fullhash || [])
    .find(hash => name.includes(hash));
}

// removes the hash added by an earlier pipeline
function stripHash(name, hash) {
  return hash ? name.replace('.' + hash, '') : name;
}

// Puts the new hash before the extension. When webpack’s hash is in the query,
// the new one goes next to it, so the name of the file on disk stays stable.
function addHash(name, hash, webpackHashInQuery) {
  if (webpackHashInQuery) {
    return `${name}.${hash}`;
  }

  const queryStart = name.indexOf('?');
  const file = queryStart < 0 ? name : name.slice(0, queryStart);
  const query = queryStart < 0 ? '' : name.slice(queryStart);
  const extension = path.posix.extname(file);

  return `${file.slice(0, file.length - extension.length)}.${hash}${extension}${query}`;
}

// hashes the content the way webpack is configured to do it
function getContentHash(compilation, content, length) {
  const { hashFunction, hashDigest, hashSalt } = compilation.outputOptions;
  const hash = compilation.compiler.webpack.util.createHash(hashFunction);

  if (hashSalt) {
    hash.update(hashSalt);
  }

  // base64 digests may contain characters which aren't allowed in file names
  return hash.update(content).digest(hashDigest).replace(/[/+=]/g, '_').slice(0, length);
}

function createSource(css, map, name) {
  if (!map) {
    return new RawSource(css);
  }

  const json = map.toJSON();
  json.file = path.posix.basename(name.split('?')[0]);

  return new SourceMapSource(css, name, json);
}

function writeAsset(compilation, name, source, info) {
  if (compilation.getAsset(name)) {
    compilation.updateAsset(name, source, info);
  } else {
    compilation.emitAsset(name, source, info);
  }
}

// Writes the result of the pipeline. A new file made from a hashed one gets an extra hash of its
// own content, so its name changes together with the pipeline.
function writeResult(compilation, task, css, map) {
  const { from, to, inPlace, info, nameHash } = task;

  if (inPlace && !info.pipelineHash) {
    // webpack owns this name, and its runtime relies on it
    compilation.updateAsset(from, createSource(css, map, from));
    return;
  }

  if (!nameHash) {
    writeAsset(compilation, to, createSource(css, map, to), {});
    return;
  }

  const hash = getContentHash(compilation, css, nameHash.length);
  const inQuery = from.indexOf('?') >= 0 && from.slice(from.indexOf('?')).includes(nameHash)
    && !info.pipelineHash;
  const name = inPlace
    ? from.replace(info.pipelineHash, hash)
    : addHash(to, hash, inQuery || info.hashInQuery);

  // the source map comment was written before the final name was known
  const toFile = path.posix.basename(to);
  const nameFile = path.posix.basename(name);
  const code = css.split(`sourceMappingURL=${toFile}.map`).join(`sourceMappingURL=${nameFile}.map`);

  if (inPlace && name !== from && !compilation.getAsset(name)) {
    compilation.renameAsset(from, name);
  }

  writeAsset(compilation, name, createSource(code, map, name), {
    contenthash: hash,
    pipelineHash: hash,
    hashInQuery: inQuery || info.hashInQuery,
    immutable: info.immutable
  });
}

function createReport(file, message) {
  const report = new WebpackError(`${PLUGIN_NAME}: ${file}: ${message}`);
  report.file = file;

  return report;
}

/**
 * @param {Object} options.processor is a PostCSS processor instance
 * @param {Function} [options.predicate] is a function invoked per CSS file
 * @param {Function} [options.transformName] is a function which returns a new filename for the processed asset
 * @param {String} [options.suffix] is a string attached to the end of a new file (i.e. style.suffix.css, defaults to 'processed')
 * @param {String} [options.prefix] is a string attached to the beginning of a new file (i.e. prefix.style.css)
 * @param {Object} [options.map] is a PostCSS source maps configuration
 */
function PostCssPipelineWebpackPlugin(options) {
  if (!options.processor) {
    throw new Error('You must provide a PostCSS processor instance');
  }

  const { version } = options.processor;

  if (version && !version.startsWith('8.')) {
    throw new Error(`PostCSS 8 is required, but the processor comes from PostCSS ${version}`);
  }

  this._options = Object.assign({
    predicate: () => true,
    suffix: 'processed',
    prefix: ''
  }, options);
}

PostCssPipelineWebpackPlugin.prototype.apply = function (compiler) {
  compiler.hooks.compilation.tap(PLUGIN_NAME, (compilation) => {
    compilation.hooks.processAssets.tapPromise({
      name: PLUGIN_NAME,
      stage: Compilation.PROCESS_ASSETS_STAGE_DERIVED
    }, assets => this.executePipeline(assets, compilation));
  });
};

/**
 * @param {Object} assets is a map of the compilation assets
 * @param {Object} [compilation] receives warnings and errors. Without it the errors are thrown.
 */
PostCssPipelineWebpackPlugin.prototype.executePipeline = function (assets, compilation) {
  const _options = this._options;
  const predicate = _options.predicate;
  const transformName = _options.transformName;
  const suffix = _options.suffix;
  const prefix = _options.prefix;
  const processor = _options.processor;
  const map = _options.map;

  const tasks = Object.keys(assets)
    .filter(k => (
      // the hashes added by the plugin are hidden from the predicate
      MASK.test(k) && predicate(stripHash(k, compilation && compilation.getAsset(k).info.pipelineHash))
    ))
    .map(name => {
      const info = (compilation && compilation.getAsset(name).info) || {};
      const sourceName = stripHash(name, info.pipelineHash);
      const destFilename = typeof transformName === 'function'
        ? transformName(sourceName)
        : getTargetFileName(sourceName, prefix, suffix);

      const prevMap = assets[name].map();

      return {
        info,
        nameHash: findNameHash(name, info),
        inPlace: destFilename === sourceName,
        from: name,
        to: destFilename,
        map: prevMap ? Object.assign({ prev: prevMap }, map) : map
      }
    })
    .map(options => {
      // console.log(options);

      return (
        processor
          .process(assets[options.from].source(), options)
          .then((result) => {
            const { css, map } = result;

            if (compilation) {
              result.warnings().forEach(warning => {
                compilation.warnings.push(createReport(options.from, warning.toString()));
              });
            }

            if (compilation) {
              writeResult(compilation, options, css, map);
            } else {
              assets[options.to] = createSource(css, map, options.to);
            }
          }, (error) => {
            if (!compilation) {
              throw error;
            }

            compilation.errors.push(createReport(options.from, error.message));
          })
      );
    });

  return Promise.all(tasks)
    .then(() => assets);
};

module.exports = PostCssPipelineWebpackPlugin;
