// vitest's stdin is never a terminal, and prompts only run on one. Every test is written as if a
// person were at the keyboard; the ones that check the opposite say so with `withoutTerminal()`.
Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
