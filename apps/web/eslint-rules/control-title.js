/**
 * Every control needs a `title` (AGENTS.md, "UI tooltips"). Hidden inputs are exempt, and so
 * is a control that spreads props inside components/ui, where the caller supplies the title.
 */
const CONTROLS = new Set([
  'button', 'input', 'select', 'textarea',
  'Button', 'Input', 'PasswordInput', 'SelectTrigger', 'Switch', 'Textarea',
  'motion.button',
]);

const nameOf = (node) =>
  node.type === 'JSXMemberExpression' ? `${nameOf(node.object)}.${node.property.name}` : node.name;

/** True for title="", title={''} and a bare `title`. */
function isEmpty(attribute) {
  const value = attribute.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : attribute.value;
  return !value || (value.type === 'Literal' && !String(value.value ?? '').trim());
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'require a title on every interactive control' },
    messages: { missing: '<{{name}}> needs a short `title` that says what it does.' },
    schema: [{ type: 'object', properties: { allowSpread: { type: 'boolean' } }, additionalProperties: false }],
  },
  create(context) {
    const allowSpread = context.options[0]?.allowSpread ?? false;
    return {
      JSXOpeningElement(node) {
        const name = nameOf(node.name);
        if (!CONTROLS.has(name)) return;
        if (allowSpread && node.attributes.some((a) => a.type === 'JSXSpreadAttribute')) return;
        const find = (key) => node.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === key);
        if (find('type')?.value?.value === 'hidden') return;
        const title = find('title');
        if (!title || isEmpty(title)) context.report({ node, messageId: 'missing', data: { name } });
      },
    };
  },
};
