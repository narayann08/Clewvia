// A repository's address on GitHub. Apart from the code that downloads one and
// importing nothing, so the landing page can check an address in the browser.

export interface RepositoryName {
  owner: string;
  name: string;
}

// GitHub's own rules. An owner is letters, digits and single hyphens, up to 39
// characters; a repository name is letters, digits, '.', '-' and '_'.
const OWNER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const NAME = /^[\w.-]{1,100}$/;

/**
 * Reads github.com/owner/name out of what someone pasted, with or without the
 * scheme, a trailing slash or .git, or as the SSH address GitHub offers to copy
 * (git@github.com:owner/name.git), which names the same repository. GitHub matches names without regard to
 * case, so both come back in lower case: two spellings are one repository.
 */
export function parseRepositoryAddress(input: string): RepositoryName | { error: string } {
  const text = input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(?:ssh:\/\/)?git@github\.com[:/]/i, "github.com/")
    .replace(/^www\./i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  if (text === "") return { error: "Paste a repository's address, such as github.com/owner/name." };
  if (!/^github\.com\//i.test(text)) return { error: "Only repositories on github.com can be analysed." };

  const [owner = "", rawName = "", ...rest] = text.slice("github.com/".length).split("/");
  const name = rawName.replace(/\.git$/i, "");
  if (rest.length > 0) {
    return { error: `That's a page inside a repository. Paste the repository's own address, github.com/${owner}/${name}.` };
  }
  if (!OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") {
    return { error: "That isn't a repository address. It should look like github.com/owner/name." };
  }
  return { owner: owner.toLowerCase(), name: name.toLowerCase() };
}
