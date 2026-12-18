const messages = {
  select: 'Use picker from picker.ts or dropdownTrigger and opensMenu from kit.ts.',
  textarea: 'Use heldBox from boxes.ts or createProse in plain mode for multiline editing.',
  number: 'Use numInput from num_input.ts for number fields.',
  time: 'Use timePicker from time_picker.ts for local times.',
  search: 'Use searchBox from kit.ts for search fields.'
};

function string(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length)
    return node.quasis[0].value.cooked;
}

function member(node) {
  if (node.type === 'MemberExpression')
    return node.computed ? string(node.property) : node.property.name;
}

module.exports = {
  meta: { type: 'problem', schema: [], messages },
  create(context) {
    function tag(node, name) {
      const messageId = name?.toLowerCase();
      if (messageId === 'select' || messageId === 'textarea') context.report({ node, messageId });
    }

    function input(node, type, receiver) {
      const messageId = type?.toLowerCase();
      if (!['number', 'time', 'search'].includes(messageId)) return;
      // Protocol objects also have a type property.
      if (receiver && context.sourceCode.parserServices?.getTypeAtLocation) {
        const services = context.sourceCode.parserServices;
        const target = services.getTypeAtLocation(receiver).getNonNullableType();
        if (!['HTMLInputElement', 'HTMLElement', 'Element'].includes(target.getSymbol()?.name))
          return;
      }
      context.report({ node, messageId });
    }

    function markup(node, value) {
      if (typeof value !== 'string' || !value.includes('<')) return;
      // Skip comments and keep quoted attribute values intact, including ">".
      const tags =
        /<!--[\s\S]*?-->|<([a-z][a-z0-9:._-]*)(?=[\s/>]|$)((?:"[^"]*"|'[^']*'|[^>"'])*)/giu;
      for (const [, name, attrs] of value.matchAll(tags)) {
        if (!name) continue;
        if (name.toLowerCase() !== 'input') {
          tag(node, name);
          continue;
        }
        const attributes = /\s([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+)))?/gu;
        for (const [, key, double, single, bare] of attrs.matchAll(attributes)) {
          if (key.toLowerCase() !== 'type') continue;
          input(node, double ?? single ?? bare);
          break;
        }
      }
    }

    return {
      Literal: (node) => markup(node, node.value),
      TemplateLiteral(node) {
        markup(node, node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('…'));
      },
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const method = member(callee);
        if (
          method === 'createElement' ||
          method === 'el' ||
          (callee.type === 'Identifier' && callee.name === 'el')
        )
          tag(node, string(args[0]));
        else if (method === 'createElementNS') tag(node, string(args[1]));
        else if (method === 'setAttribute' && string(args[0])?.toLowerCase() === 'type')
          input(node, string(args[1]), callee.object);
      },
      AssignmentExpression(node) {
        if (member(node.left) === 'type') input(node, string(node.right), node.left.object);
      }
    };
  }
};
