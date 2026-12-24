/** Mention markup belongs to the editor atom and the shared chat renderer. */
const boundary = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      shared:
        'Construct mention pills through prose.ts or mention_pill.ts. A scoped exception needs an explanation.'
    }
  },
  create(context) {
    const check = (node, value) => {
      if (typeof value === 'string' && /(^|[\s"'])(pchip|sref)(?=[\s"']|$)/u.test(value))
        context.report({ node, messageId: 'shared' });
    };
    return {
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked)
    };
  }
};

module.exports = { rules: { 'mention-pills': boundary } };
