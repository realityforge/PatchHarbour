export type PatternKind = "glob" | "regex";

export type PatternCompilation =
  | {
      readonly ok: true;
      readonly kind: PatternKind;
      readonly expression: string;
      readonly matches: (path: string) => boolean;
    }
  | { readonly ok: false; readonly error: string };

function globToRegex(glob: string): string {
  let source = "^";

  for (let index = 0; index < glob.length; index += 1) {
    const character = glob.charAt(index);
    if (character === "*") {
      if (glob.charAt(index + 1) === "*") {
        index += 1;
        if (glob.charAt(index + 1) === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (character === "?") {
      source += "[^/]";
    } else {
      source += character.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    }
  }

  return `${source}$`;
}

export function compilePathPattern(input: string): PatternCompilation {
  const expression = input.trim();
  if (!expression) {
    return { ok: false, error: "Enter a file pattern." };
  }

  const isRegex =
    expression.startsWith("/") &&
    expression.endsWith("/") &&
    expression.length >= 2;
  const kind: PatternKind = isRegex ? "regex" : "glob";
  const source = isRegex ? expression.slice(1, -1) : globToRegex(expression);

  try {
    const regex = new RegExp(source);
    return { ok: true, kind, expression, matches: (path) => regex.test(path) };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Invalid regular expression";
    return { ok: false, error: detail };
  }
}
