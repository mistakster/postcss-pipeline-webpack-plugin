import type { ProcessOptions, Processor } from 'postcss';
import type { Compiler } from 'webpack';

declare namespace PostCssPipelineWebpackPlugin {
  interface Options {
    /** A PostCSS processor instance */
    processor: Processor;
    /** Selects the CSS files to process. All of them by default. */
    predicate?: (name: string) => boolean;
    /** Returns the name of the new file. Takes precedence over `prefix` and `suffix`. */
    transformName?: (name: string) => string;
    /** Added to the end of the file name. `processed` by default, a falsy value skips it. */
    suffix?: string | false | null;
    /** Added to the beginning of the file name */
    prefix?: string | false | null;
    /** PostCSS source map options */
    map?: ProcessOptions['map'];
  }
}

declare class PostCssPipelineWebpackPlugin {
  constructor(options: PostCssPipelineWebpackPlugin.Options);
  apply(compiler: Compiler): void;
}

export = PostCssPipelineWebpackPlugin;
