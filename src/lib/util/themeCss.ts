// The rules a user's theme must pass (fableUpdates2 task 27). Checked on Preview, on Save and again before a theme is
// applied, so a text that reached the table some other way is still refused. They keep a theme from making the browser
// fetch anything: without a fetch, CSS can't send what is on the screen anywhere. The database checks only the length
// (user_settings_custom_css_check).

export const THEME_MAX_LENGTH = 20000;

// Found without regard to case, as the browser reads them. A backslash is refused outright: a CSS escape can spell any
// of these words (\75 rl( is url().
const FORBIDDEN: { pattern: RegExp, problem: string }[] = [
    {pattern: /@import/i, problem: `"@import" isn't allowed: a theme can't load other stylesheets.`},
    {pattern: /url\(/i, problem: `"url(" isn't allowed: a theme can't load pictures, fonts or other files.`},
    {pattern: /image-set\(/i, problem: `"image-set(" isn't allowed: a theme can't load pictures.`},
    {pattern: /src\(/i, problem: `"src(" isn't allowed: a theme can't load files.`},
    {pattern: /\\/, problem: `Backslashes aren't allowed: a CSS escape could spell one of the words above.`},
];

// Every problem with a theme's text, one sentence each; empty when it may be saved and applied
export function themeProblems(css: string): string[] {
    const problems: string[] = [];
    if (css.length > THEME_MAX_LENGTH) {
        problems.push(`Too long: ${css.length.toLocaleString(`en-US`)} characters, the limit is ${THEME_MAX_LENGTH.toLocaleString(`en-US`)}.`);
    }
    for (const {pattern, problem} of FORBIDDEN) {
        if (pattern.test(css)) problems.push(problem);
    }
    return problems;
}
