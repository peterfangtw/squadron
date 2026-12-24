'use strict';

/**
 * The six action-button class names as one pattern, for the
 * `squadron/action-buttons` lint, which runs as CommonJS and cannot import
 * `src/ui/action_class.ts`. `action_class.test.ts` holds it to
 * `ACTION_TOKENS`, so the two cannot drift.
 *
 * A token is bounded by anything that is not a name character, so it is found
 * inside a class string (`'cta action-fill'`) and a selector
 * (`'.action-line:hover'`) alike, and `action-fills` or `my-action-fill` is not
 * one. No `g` flag: a shared global pattern carries `lastIndex` between calls.
 */
const ACTION_TOKEN_RE = /(?<![\w-])action-(?:fill|line|text|danger|warn|queue)(?![\w-])/;

module.exports = { ACTION_TOKEN_RE };
