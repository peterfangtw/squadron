const { ACTION_TOKEN_RE } = require('./action_tokens.cjs');

// Retired rank classes, as a class string or a compound selector. Bare `b`,
// `go` and `danger` collide with spans and keys; the rendered guard owns paint.
// Split arguments (`classList.add('b', 'pri')`) and reordered strings stay a
// review item.
const RETIRED_RE = /(?<![\w-])(?:b[ .](?:pri|sec|dgr)|sact[ .]go|fbtn[ .]danger|faction)(?![\w-])/u;

// A string that ends where a rank token would be finished at run time:
// `'action-' + kind`, `` `action-${kind}` ``.
const RANK_PREFIX_RE = /(?<![\w-])action-$/u;

const messages = {
  rank: 'Build action-button classes with actionClass, action or setAction, and find a button by its hook, never by its rank.',
  retired:
    'This rank class is retired. Use actionClass, action or setAction for paint and a named hook to find the button.'
};

module.exports = {
  meta: { type: 'problem', schema: [], messages },
  create(context) {
    const check = (node, value) => {
      if (typeof value !== 'string') return;
      if (ACTION_TOKEN_RE.test(value)) context.report({ node, messageId: 'rank' });
      else if (RETIRED_RE.test(value)) context.report({ node, messageId: 'retired' });
    };
    // The static text a `+` chain ends in, or undefined when it ends in an expression.
    const tail = (node) => {
      if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : undefined;
      if (node.type === 'TemplateLiteral') return node.quasis.at(-1)?.value.cooked ?? undefined;
      if (node.type === 'BinaryExpression' && node.operator === '+') return tail(node.right);
      return undefined;
    };
    return {
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked),
      BinaryExpression: (node) => {
        if (node.operator !== '+') return;
        const left = tail(node.left);
        if (left !== undefined && RANK_PREFIX_RE.test(left))
          context.report({ node, messageId: 'rank' });
      },
      TemplateLiteral: (node) => {
        const built = node.quasis
          .slice(0, node.expressions.length)
          .some((quasi) => RANK_PREFIX_RE.test(quasi.value.cooked ?? ''));
        if (built) context.report({ node, messageId: 'rank' });
      }
    };
  }
};
