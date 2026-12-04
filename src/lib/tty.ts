/**
 * Whether a prompt issued now could actually be answered.
 *
 * A prompt written to a non-interactive stdin never settles: the process hangs for as long as the
 * stream is held open, then exits `0` the moment it reaches EOF — reporting success for a command
 * that never ran. Anything that decides to prompt on the user's behalf has to check this first.
 */
export function isInteractive(): boolean {
	return globalThis.process?.stdin?.isTTY === true;
}
