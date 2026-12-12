/** Paths in a repository use git's separators, independent of the machine. */
export const repositoryPath = (path: string): boolean => path !== '' && !path.includes('\\') && !path.includes('\0') && !/^[A-Za-z]:/.test(path) && path.split('/').every((name) => name !== '' && name !== '.' && name !== '..');

export const sourcePath = (path: string): boolean => repositoryPath(path) && path.split('/').every((name) => name.toLowerCase() !== '.git');

export const markdownPath = (path: string): boolean => /\.(md|markdown)$/i.test(path);
export const documentPath = (path: string): boolean =>
  sourcePath(path) && markdownPath(path) && path.isWellFormed() && [...path].length <= 1000 && !/\p{Cc}/u.test(path);

export const comparePaths = (left: string, right: string): number => Buffer.compare(Buffer.from(left), Buffer.from(right));
