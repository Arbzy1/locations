import { RuleTester } from "eslint";
import { describe, it } from "vitest";
import controlTitle from "../../../../apps/web/eslint-rules/control-title.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
});
const missing = (name: string) => [{ messageId: "missing", data: { name } }];

tester.run("control-title", controlTitle, {
  valid: [
    `<button title="Close">x</button>`,
    "<Button title={`Open ${day}`}>Open</Button>",
    `<Switch title={label} />`,
    `<input type="hidden" name="token" />`,
    `<a href="/day">Not a control</a>`,
    { code: `<input ref={ref} {...props} />`, options: [{ allowSpread: true }] },
  ],
  invalid: [
    { code: `<button>x</button>`, errors: missing("button") },
    { code: `<Button aria-label="Close">x</Button>`, errors: missing("Button") },
    { code: `<select title=""><option>a</option></select>`, errors: missing("select") },
    { code: `<textarea title={" "} />`, errors: missing("textarea") },
    { code: `<Input title />`, errors: missing("Input") },
    { code: `<motion.button whileTap={tap}>x</motion.button>`, errors: missing("motion.button") },
    { code: `<PasswordInput {...field} />`, errors: missing("PasswordInput") },
    { code: `<input type="checkbox" /> `, options: [{ allowSpread: true }], errors: missing("input") },
  ],
});
