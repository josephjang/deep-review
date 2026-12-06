# Technical Design: The Codex plugin

Product part: [2026-12-05-codex-plugin.requirements.md](2026-12-05-codex-plugin.requirements.md).

## Summary

This document is the technical design of the Codex plugin. It uses the terms that the requirements define ([Terms](2026-12-05-codex-plugin.requirements.md#terms)).

The sources of the Codex artifact take the layout of a plugin. `skill/codex` gets a manifest, `plugin.json`, and the skill moves to `skill/codex/skills/deep-review/`. The build copies the sources to `dist/codex` as before this change. It puts the engine in the skill directory, computes the version from the files, and writes the version into the manifest. A new source file at the root, `.agents/plugins/marketplace.json`, is the catalog for Codex.

The build also compares the engine directories of the 2 artifacts and fails when they differ. A new command, `npm run smoke:codex-plugin`, repeats the measurements of the install with the `codex` program of the machine.

Codex gives the model only the first 8,000 bytes of the `SKILL.md` of this plugin ([C18](#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)). Thus most of the skill text moves to 4 reference files in `skills/deep-review/references/`. `SKILL.md` keeps the rules for each request and a pointer to each file ([TD9](#td9-the-skill-is-a-router-to-4-reference-files)). The skill of the plugin for Claude Code stays one file ([TD11](#td11-the-claude-skill-stays-one-file)).

No file under `src/` changes except files of `src/build/`. The bundle of the engine keeps its bytes.

## Non-Goals

### NG1: No change of the engine, the roles or the ledger

The command, the checkpoint, the roles and the adapters do not change. No event kind changes, so no golden fixture is necessary.

### NG2: No change of the Claude Code target

The target `claude` of the build keeps its source, its destination and the place of its engine. `dist/claude` has the same bytes after this change, and its skill stays one file ([TD11](#td11-the-claude-skill-stays-one-file)).

### NG3: No use of the app server of Codex in a committed script

The measurements of this document used the app server protocol of Codex to list skills. Codex marks that protocol as experimental. The command of the repository uses only the commands `codex plugin` and `codex debug prompt-input` ([TD7](#td7-the-command-of-the-measurements-uses-a-local-repository-behind-a-git-address)).

## Context

### The build before this change

`src/build/artifacts.ts` lists 2 targets. Each target copies a source directory to a destination under `dist/`, byte for byte: `skill/claude` to `dist/claude`, and `skill/codex` to `dist/codex`. `src/build/bundle.ts` then puts the engine in `<destination>/engine/`: the bundle `main.mjs`, the sidecar `engine.json` and a copy of `roles/`. `src/build/run.ts` assembles each target in a temporary directory. Then it replaces `dist/`, or with `--verify` it compares the temporary tree with the committed one.

The Codex artifact has 2 source files, `SKILL.md` and `agents/openai.yaml`. Its skill text says that the engine is in the directory of the skill.

### How the measurements ran

The measurements ran on 2026-12-05 on Linux, with Codex CLI 0.174.0. Each ran in a new Codex home, set with the variable `CODEX_HOME`, and with a temporary home directory. The Codex home had no account, and no model ran. The marketplace was a local Git repository with the 2 catalogs and the artifacts of this repository. A global Git configuration of the test replaced a placeholder HTTPS address with the path of that repository. Thus Codex treated the repository as a Git marketplace.

The measurements read 3 things: the output of the commands `codex plugin`, the files of the Codex home, and the lists of skills. The lists came from `codex debug prompt-input`, which prints what the model sees, and from the request `skills/list` of the app server. The temporary directories are not kept. The command of [TD7](#td7-the-command-of-the-measurements-uses-a-local-repository-behind-a-git-address) repeats the measurements that the requirements use.

Where a statement below comes from the source of Codex, it names the file at the tag `rust-v0.174.0` of <https://github.com/openai/codex>. The documentation is "Package your plugin", <https://developers.openai.com/plugins/build/plugins>.

The review of this proposal added measurements and reads of the source to some items. 2 reviewers and one more agent ran Codex CLI 0.174.0 on Linux, each in a temporary Codex home. They also read the source at the same tag. Each of these statements says if a measurement or the source gives it. The review gave some files of the source by name and lines only, such as `store.rs:31`. A search of the repository of Codex at the tag finds each.

### C1: Codex reads the first catalog that it finds, in a fixed order

The order is `.agents/plugins/marketplace.json`, `.agents/plugins/api_marketplace.json`, `.claude-plugin/marketplace.json`, `.cursor-plugin/marketplace.json` (source: `codex-rs/core-plugins/src/marketplace.rs`). With the 2 catalogs of this design in one repository, Codex listed only the plugin of the catalog for Codex (measured). The documentation names `.claude-plugin/marketplace.json` a legacy-compatible marketplace.

### C2: With only the catalog of Claude Code, Codex installs the plugin for Claude Code

In a copy of the repository as it is before this change, `codex plugin marketplace add` and `codex plugin add deep-review@deep-review` succeeded. Codex installed `dist/claude` with the version `local`. Its skill had the name `deep-review:deep-review` and the text for Claude Code. `codex debug prompt-input` listed that skill for the model, so Codex does not read `disable-model-invocation`. The request `hooks/list` of the app server showed the `SessionStart` hook of the plugin, with the trust status `untrusted`.

### C3: A Git marketplace is a full clone in the Codex home

`codex plugin marketplace add <git source>` cloned the repository to `<Codex home>/.tmp/marketplaces/deep-review`. The clone was not shallow. Codex wrote the source to `config.toml`, as the table `[marketplaces.deep-review]`. With `--sparse .agents/plugins --sparse dist/codex`, the clone was a partial clone that checked out only those 2 directories, and a later upgrade kept that form. `--ref` records a Git ref in the same table.

### C4: An install is a copy in a directory that the version names

`codex plugin add deep-review@deep-review` copied the directory of the plugin to `<Codex home>/plugins/cache/deep-review/deep-review/<version>/`. It wrote `[plugins."deep-review@deep-review"]` with `enabled = true` to `config.toml`.

A manifest of an older format with no version, such as the manifest of the plugin for Claude Code in [C2](#c2-with-only-the-catalog-of-claude-code-codex-installs-the-plugin-for-claude-code), gave the directory `local`. The documentation gives the same path and the same name `local`. A portable `plugin.json` at the root with `$schema` and no version gave the directory `1.0.0` (measured in the review, and source: `store.rs:31` and `store.rs:425-436`). The version `local` (`installed.rs:10`) applies only to a manifest of the older format. The page of OpenAI on a submission names `version` as required in the format of Codex ("Upload and submit your plugin", <https://developers.openai.com/plugins/deploy/submission>).

### C5: The portable manifest at the root is sufficient

Codex installed a plugin whose only manifest was `plugin.json` at its root, with `$schema`, `name`, `version` and `description`. It found the skill under `skills/` with no `skills` field. It read the display name, the short description, the developer name and the category from `extensions.com.openai.interface`. The documentation says that the root `plugin.json` is the portable entry point and that `.codex-plugin/plugin.json` is a compatibility fallback. Codex ignored a `plugin.json` at the root without the exact `$schema` `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`, and it gave no error (measured in the review). The plugin then installed with the version `local`.

### C6: A skill of a plugin has the name `<plugin>:<skill>`

The request `skills/list` gave the skill the name `deep-review:deep-review`, with the path of `SKILL.md` in the installed copy and the plugin `deep-review@deep-review`. It gave the display name, the short description and the default prompt of `agents/openai.yaml` in the skill directory. The text that Codex gives the model says that skills of plugins have the prefix `plugin_name:`.

### C7: Codex shows the skill to the model only when the skill permits it

With `allow_implicit_invocation: false`, `codex debug prompt-input` did not list the skill. With `true`, as a control, it listed `deep-review:deep-review`. Thus Codex reads the policy of `agents/openai.yaml` for a skill of a plugin.

### C8: A typed name selects only a skill with that full name

Codex reads each `$name` of a message. The characters of a name include `:`. 2 parts of the source read the name, and no measurement shows them in a session:

- `codex-rs/skills/src/mentions.rs` and `selection.rs` select a skill only if its name is equal to the typed name, and exactly one enabled skill has that name.
- `codex-rs/ext/skills/src/selection.rs` puts the text of a skill in the prompt. It takes the first enabled skill with that name (`find(|entry| entry.enabled && entry.name == name)`, and `codex-rs/ext/skills/src/extension.rs:352`).

Thus `$deep-review` does not select `deep-review:deep-review`. With 2 skills of the name `deep-review`, the result is not known. The first part selects neither skill. The second part can put the text of one of them in the prompt with no message, and that skill can be the old one. The acceptance runs record what occurs ([OQ2](#oq2-what-does-a-user-see-who-types-deep-review)).

### C9: An upgrade installs the plugin again when the commit is new

`codex plugin marketplace upgrade deep-review` read the commit of the remote. With no new commit, it changed nothing. With a new commit, it cloned again and installed the plugin again. The measurements had 3 cases:

- A new version in the manifest: the new directory replaced the old one.
- The same version with changed files: the files in the directory were the new ones.
- A version that sorts lower: the new directory replaced the old one.

The source gives the reason. After an upgrade that moved a snapshot, Codex installs the configured plugins of that marketplace again. It does so in a mode that does not compare versions (`ForceReinstall` in `codex-rs/core-plugins/src/manager.rs`).

### C10: Codex runs the same upgrade when a thread starts

After a new commit, a `thread/start` of the app server updated the snapshot and the installed copy in less than 12 seconds. No command asked for the update. The source starts a background thread, `plugins-marketplace-auto-upgrade`, for each configured Git marketplace (`maybe_start_plugin_startup_tasks_for_config` in `manager.rs`). When that update fails, Codex prints a warning that starts with `Codex could not update marketplace`, and it keeps the old installed copy (source: `manager.rs`). No measurement used the interactive `codex` or `codex exec`. The acceptance runs do.

### C11: A version is a name of a directory, and Codex orders versions only when 2 directories exist

Codex accepts letters, digits, `.`, `+`, `_` and `-` in a version (source: `codex-rs/core-plugin-common/src/installed.rs`). The version `0.0.0+eea3288333ed` installed and updated (measured). When more than one version directory exists, the active one is `local` if it exists. If not, it is the one that sorts last, by the rules of semantic versions when both parse, and as text if not. An install fails with an error when it cannot remove an older directory that sorts after the new one.

A second mode of the source installs again only when the version string changed (`IfVersionChanged`). Codex uses it when the request `plugin/list` of the app server lists the plugins. The mode applies to each marketplace except the curated marketplace of OpenAI, also to a Git marketplace (source: `loader.rs:552-555`). [C16](#c16-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy) gives what this mode does in a checkout of deep-review.

### C12: A marketplace that is a local path does not follow the checkout

With `codex plugin marketplace add <path of a checkout>`, the installed copy is still a copy in the cache. A change of the checkout did not reach it, with the same version or with a new one. A second `codex plugin add deep-review@deep-review` replaced the copy in both cases. `codex plugin marketplace upgrade` refused the marketplace, because it is not a Git marketplace.

### C13: The copied skill and the plugin load together

With `~/.agents/skills/deep-review` and the installed plugin, `skills/list` gave 2 skills: `deep-review` and `deep-review:deep-review`. Codex looks for `SKILL.md` in each directory under `~/.agents/skills`. Thus a copy of the new `dist/codex` to `~/.agents/skills/deep-review` gave a skill `deep-review` at `skills/deep-review/SKILL.md` under it. The same copy on top of an older copy gave 2 skills with the name `deep-review`.

### C14: A plugin whose root is the skill directory gives no skill

A plugin with `SKILL.md` at its root and `"skills": "./"` in `.codex-plugin/plugin.json` installed, but Codex listed no skill of it. Thus the old layout of `dist/codex` cannot be a plugin with one more file.

### C15: A remove deletes the copy and the entry

`codex plugin remove deep-review@deep-review` removed the installed copy and the table of the plugin in `config.toml`. `codex plugin marketplace remove deep-review` removed the snapshot and the table of the marketplace.

### C16: A list of the plugins in a checkout of deep-review can replace the installed copy

With the catalog at the root of the repository, each checkout of deep-review is also a marketplace with the name `deep-review`. Its plugin has the same plugin ID as the installed plugin, `deep-review@deep-review`. The request `plugin/list` of the app server has a field `cwds`, a list of current directories. Codex reads the catalog of the repository of each of these directories (source: `codex-rs/core-plugins/src/marketplace.rs:467-505` and `codex-rs/app-server-protocol/src/protocol/v2/plugin.rs:132-137`). It sorts the roots of the marketplaces by their paths. For each plugin ID, it uses the marketplace whose root sorts first (`manager.rs:3915-3951`).

Then `plugin/list` compares the version of each configured plugin with the version of its installed copy. When the 2 differ, it installs the plugin again. This is the mode `IfVersionChanged` (`manager.rs:3359-3372` and `loader.rs:667-672`). Thus the plugin of a checkout replaces the installed copy when 2 conditions are true. The root of the checkout sorts before the snapshot, and the 2 versions differ. A list can also install a plugin that has no installed copy, but only if `config.toml` has its table, such as `[plugins."deep-review@deep-review"]` (`marketplace_context.rs:90-114` and `loader.rs:675-683`).

The review measured the replacement 3 times. Codex installed the version `0.0.0+aaaa` from a Git marketplace. Then a `plugin/list` with `cwds` in a checkout replaced the installed copy in less than 0.1 seconds. The new copy had the files of the checkout and its version, `0.0.0+bbbb`. The path of the checkout sorted before `<Codex home>/.tmp/marketplaces/deep-review`. A later `plugin/list` from a directory whose path sorts after the snapshot installed the version of the Git marketplace again.

The interactive `codex` sends `plugin/list` in these cases, each time with the current directory of the session:

- the command `/plugins`
- after an add, an upgrade or a remove of a marketplace
- after an install or a remove of a plugin
- after an import of a configuration.

The source of these cases is `chatwidget/plugins.rs:74,202-209`, `event_dispatch.rs:1979-2079,3230` and `background_requests.rs:1137-1150` of the interactive `codex`. At the start of a session, the interactive `codex` sends `plugin/installed`, which installs nothing (`chatwidget/plugins.rs:842-900`). `codex exec` sends no `plugin/list`. The plugin views of the IDE extension and of the app send it, but no measurement and no read of their source shows it.

A constant version does not prevent the replacement (measured in the review). With the version `0.0.0` on both sides, separate processes changed nothing. But one process of the app server listed the plugins from the Codex home, then from the checkout, then from the Codex home again. The second list replaced the installed copy, and the third list installed the copy of the Git marketplace again.

The source gives the reason. An earlier list in the same process can find the same plugin and version at another path of a marketplace. Then Codex uses `ForceReinstall`, which does not compare versions, in place of `IfVersionChanged` (`manager.rs:3539-3566`).

A constant version also adds a case in which the installed copy does not update (measured in the review). An upgrade moved the snapshot but did not write the cache, because the directory of the cache was read-only. The next upgrade printed "already up to date". With the version `0.0.0`, the installed copy stayed old until the next commit. With a computed version, the next `plugin/list` installed the new version.

### C17: The sandbox of Codex runs the installed engine on Linux

Both reviewers of this proposal ran the engine of an installed copy in the sandbox of Codex (measured in the review). The command was `codex sandbox -c sandbox_mode="read-only" node <Codex home>/plugins/cache/deep-review/deep-review/<version>/skills/deep-review/engine/main.mjs`, with arguments of the engine. The sandbox ran `node`, and `node` read and ran the file. The same command with `sandbox_mode="workspace-write"` gave the same result.

The Codex home of these measurements was under `/tmp`, not `~/.codex`. On Windows, the sandbox mode `elevated` of Codex runs commands as a separate user. No measurement shows if that user can read `%USERPROFILE%\.codex`.

### C18: Codex cuts `SKILL.md` of the plugin at 8,000 bytes

When the user names a skill, Codex puts the text of its `SKILL.md` in the prompt. The text comes between `<skill>` and `</skill>`, after the name of the skill and the path of the file (source: `codex-rs/ext/skills/src/fragments.rs:124-126`). For a skill of a plugin with the portable manifest, Codex first cuts this text to 8,000 bytes, at the boundary of a character. The limit is `MAX_SKILL_PROMPT_BYTES` (`codex-rs/ext/skills/src/render.rs:25` and `:1206-1207`). `codex-rs/ext/skills/src/host_prompt.rs:84-93` applies it only to the skills of such a plugin. `codex-rs/ext/skills/src/extension.rs:399-412` applies the same limit to each skill that the skills extension of Codex puts in the prompt.

The limit counts the whole file, with its front matter, because Codex reads the whole file (`codex-rs/ext/skills/src/host_outcome.rs:151-177`). Codex finds the format of a plugin from the path of its manifest. A root `plugin.json` gives the format of Agent Plugins, and the skills of that format get the limit (`codex-rs/core-plugins/src/manifest/manifest_cache.rs:62-63`, `codex-rs/core-plugins/src/loader.rs:886-889` and `codex-rs/ext/skills/src/loader/host.rs:132`). A plugin with only `.codex-plugin/plugin.json` has the older format, and `host_prompt.rs` does not apply the limit to its skills (source).

When Codex cuts the text, it sends the user a warning: "Skill `deep-review:deep-review` exceeded the main prompt context limit and was truncated." The model does not get the warning. The text that the model gets has no mark at the cut.

The first review of the acceptance runs measured this on 2026-12-06, with `codex exec` and Codex CLI 0.174.0 on Linux (measured). The plugin was the installed copy of the head of the branch. The stderr of the run had the warning. In the record of the session, the text of the skill had 8,174 characters. These were `<skill>`, the name, the path, the first 8,000 bytes of `SKILL.md` and `</skill>`. `SKILL.md` had 14,414 bytes. The text stopped in the last sentence of step 5. Thus the model did not get steps 6 to 8, the 3 paragraphs after step 8 and the last rule. The model also started no review in that run. The run used the model gpt-6.2-sol with the reasoning effort none, and the approval policy on-request of `codex exec`. The cause is not known, and this design does not say that the cut caused it.

In earlier sessions with Codex 0.164.0 and 0.167.0, the model got the whole text of the copied skill (measured). The documentation of the skills of Codex does not state the limit. It says: "When Codex selects a skill, it still reads the full SKILL.md instructions for that skill." ("Build skills", <https://learn.chatgpt.com/docs/build-skills>).

### C19: The model gets the path of `SKILL.md` and a rule for the files that a skill names

In the prompt, the text of a skill starts with the path of its `SKILL.md` in the installed copy. The source gives this (`fragments.rs:124-126`), and the session of [C18](#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes) showed it (measured). The skill text already uses this path for its engine. It says that the engine is in "this skill's directory, the one that holds this SKILL.md".

The instructions of Codex for skills tell the model where a relative path points: "When `SKILL.md` references relative paths (e.g., `scripts/foo.py`), resolve them relative to the directory containing that expanded `SKILL.md` first" (source: `codex-rs/ext/skills/src/catalog_prompt.rs:29`). They also tell the model to read the files that a skill names: "The main agent must read each required instruction or reference file itself before acting on it." (`catalog_prompt.rs:13` and `:30`).

Codex puts these instructions in the prompt only together with its list of skills (`codex-rs/ext/skills/src/render.rs:567`). The skill of this plugin is not in that list ([C7](#c7-codex-shows-the-skill-to-the-model-only-when-the-skill-permits-it)). Thus a session can have none of these instructions, and the skill text must not depend on them.

### C20: Claude Code keeps an invoked skill after a compaction, but not the files that the model read

This item comes from 2 pages of the documentation of Claude Code, as the 2 reviewers of the split read them on 2026-12-06. No measurement of this change shows it. The pages are "Skills" (<https://code.claude.com/docs/en/skills>) and "Configure permissions" (<https://code.claude.com/docs/en/permissions>).

Claude Code gives the model the whole text of an invoked skill, and the pages give no limit for that text. After a compaction, Claude Code attaches each invoked `SKILL.md` again, with its first 5,000 tokens. It does not attach again a file that the model read. The page on skills recommends "Keep `SKILL.md` under 500 lines".

A file read needs no approval "within the working directory and additional directories". In the default mode, the Read tool asks the user for approval for a file outside them. Claude Code keeps an installed plugin under the home directory of the user, outside the working directories of a usual session.

A skill can approve tools with its list `allowed-tools`. Claude Code replaces `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` in that list only in the rules for the Bash tool. A rule for the Read tool with an absolute path needs `//` before the path. The approval of `allowed-tools` ends when the turn that invokes the skill ends.

## Design

### The layout of the sources and of the artifact (R2)

The sources of the Codex artifact are these files after this change:

```
skill/codex/plugin.json
skill/codex/skills/deep-review/SKILL.md
skill/codex/skills/deep-review/references/review.md
skill/codex/skills/deep-review/references/answers.md
skill/codex/skills/deep-review/references/check-unavailable.md
skill/codex/skills/deep-review/references/other-requests.md
skill/codex/skills/deep-review/agents/openai.yaml
```

The build writes this artifact:

```
dist/codex/plugin.json                              the source manifest, with the version
dist/codex/skills/deep-review/SKILL.md
dist/codex/skills/deep-review/references/           the 4 reference files
dist/codex/skills/deep-review/agents/openai.yaml
dist/codex/skills/deep-review/engine/main.mjs
dist/codex/skills/deep-review/engine/engine.json
dist/codex/skills/deep-review/engine/roles/
```

The directory `dist/codex/skills/deep-review` has the files that `dist/codex` has before this change, and the reference files of [the split of the skill text](#the-split-of-the-skill-text-r12). The skill text finds the engine with the words "this skill's directory", which stay true. The build copies `references/` with the other sources of the target and needs no new code for it. The Claude skill stays one file, `skill/claude/skills/deep-review/SKILL.md` ([TD11](#td11-the-claude-skill-stays-one-file)).

### The manifest (R2, R4)

`skill/codex/plugin.json` is the portable manifest. It has these fields:

- `$schema`, the schema of Agent Plugins, `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`
- `name`, which is `deep-review`
- `description`, `author` and `repository`, with the values of the manifest of the plugin for Claude Code
- `extensions.com.openai.interface`, with `displayName`, `shortDescription`, `developerName` and `category`.

The display name and the short description are the texts of `agents/openai.yaml`. The category is `Developer Tools`, the category that the curated plugins of Codex use for tools of this kind. The source manifest has no `version`. The build adds it after `name`.

The page of OpenAI on a submission requires more fields in the format of Codex, such as icons. This plugin is not submitted ([NG3 of the requirements](2026-12-05-codex-plugin.requirements.md#ng3-the-public-plugin-directory-of-openai)), and Codex installed a manifest without them ([C5](#c5-the-portable-manifest-at-the-root-is-sufficient)).

### The catalog (R1)

`.agents/plugins/marketplace.json` is a source file at the root of the repository, as `.claude-plugin/marketplace.json` is. It has this content:

```json
{
  "name": "deep-review",
  "interface": { "displayName": "deep-review" },
  "plugins": [
    {
      "name": "deep-review",
      "source": { "source": "local", "path": "./dist/codex" },
      "policy": { "installation": "AVAILABLE", "authentication": "ON_INSTALL" },
      "category": "Developer Tools"
    }
  ]
}
```

The documentation requires `policy.installation`, `policy.authentication` and `category` in each entry. The path is relative to the root of the marketplace, which is the root of the repository.

### The build (R4, R6)

An `ArtifactTarget` gets 2 more properties. `engine` is the directory of the artifact that receives `engine/`: the root for `claude`, and `skills/deep-review` for `codex`. `manifest` is the path of a manifest that gets a version: none for `claude`, and `plugin.json` for `codex`.

For each target, `runBuild` does these steps in the temporary directory:

1. Copy the sources of the target.
2. Put the engine in the directory that `engine` names.
3. If the target has a `manifest`, compute the version from the tree and write it into the manifest.
4. Compute the digest of the tree, and compare it with the committed artifact.

After `runBuild` assembles all targets, it compares the engine directories ([the next part](#the-check-of-the-2-engines-r2-r6)). Then it replaces `dist/`, or with `--verify` it reports the differences. `verify` needs no new code for the version: the manifest is one file of the tree, and an old version is a changed file.

Step 3 fails when the manifest that a target names does not exist. Its message names the target and the path of the manifest.

### The version (R4, TD3, TD4)

A new function of `src/build/artifacts.ts` computes the version. Its input is the digest of the temporary tree after step 2, which is a sorted list of each file with its SHA-256. At that moment the manifest is in its source form, with no version. The function makes one SHA-256 of that list: for each file, its path, a line feed, its digest and a line feed. The version is the version of `package.json`, a `+`, and the first 12 hexadecimal characters of that SHA-256.

The build reads `package.json` itself for this version. Before this change, only `repositoryEngine` in `src/build/bundle.ts` reads that file. A build with the engine `null`, as in many tests, reads nothing (`src/build/run.ts:55`).

The digest of the engine has the same form, `<version>+<12 characters>`, in each event and in each report. The 2 values are different, because the version of the plugin also covers the skill text, the roles and the manifest.

Step 3 reads the manifest as JSON. It fails if the manifest has a `version`, so that only the build states one. It writes the manifest again with `version` after `name`, with 2 spaces of indentation and a final line feed.

### The check of the 2 engines (R2, R6)

After `runBuild` assembles the targets, it computes the digest of the engine directory of each target. It compares each with the first. A difference throws an error that names the 2 targets and the first path that differs. The check runs for a build and for `verify`. It uses `digestTree` and `compareTrees`, which exist.

The check runs only when the build bundles an engine. Many tests run `runBuild` with the engine `null`, and `digestTree` throws an error when its root does not exist (`src/build/artifacts.ts:44`).

The 2 engines come from 2 runs of esbuild with the same input, and the build is deterministic for one version of esbuild. Thus the check fails only when that property breaks, or when a later change gives a target its own engine.

### The skill text (R3)

2 lines of the skill change. The last sentence of the description in `SKILL.md` becomes "Use only when the user asks for $deep-review:deep-review by name." The `default_prompt` of `agents/openai.yaml` becomes "Use $deep-review:deep-review to review my changes." The field `name` of the skill stays `deep-review`.

These 2 lines are a change of what the skill says. The move of the 2 files is a change of where the text is. They are different commits ([The steps of the work](#the-steps-of-the-work)). The split of the next part is a third change of the skill text.

### The split of the skill text (R12)

The split moves 4 blocks of the Codex `SKILL.md` to 4 reference files. Each block is a run of whole lines, and it moves byte for byte, in its order:

- steps 1 to 4 to `references/review.md`, 6,623 bytes
- steps 5 and 6 to `references/answers.md`, 2,748 bytes
- the second paragraph of step 7, which starts "A `check-unavailable` blocker", to `references/check-unavailable.md`, 940 bytes
- the 3 paragraphs after step 8 to `references/other-requests.md`, 2,746 bytes.

A pointer takes the place of each block. `SKILL.md` keeps the front matter, the first paragraph, the first paragraph of step 7, step 8 and the last paragraph, which have 1,357 bytes. With the 4 pointers and the paragraph of the requests, `SKILL.md` has less than 3,000 bytes (an estimate with a draft). The sizes come from the skill text at the head of the branch on 2026-12-06.

The work makes 2 commits ([The steps of the work](#the-steps-of-the-work)). The first commit moves the blocks and puts a label in the place of each block, such as "Steps 1 to 4: `references/review.md`." It changes no other byte, so it is a change of where the text is. The second commit adds the paragraph of the requests after the first paragraph of `SKILL.md`. It also changes each label to an instruction that refers to that paragraph. This is a change of what the text says. A draft of the paragraph and of 2 pointers, which the work can change:

```
Most of this skill is in 4 reference files in `references/`, in this
skill's directory, the one that holds this SKILL.md. In a reference
file, "this skill's directory" is that directory and "this SKILL.md" is
this file, and each rule of this file applies to its commands. Before
the first command of the engine, for any request, read
`references/review.md` to its end, unless its text is in front of you
now. Then read each other file of the request below to its end, with
the same condition:

- to start, resume, fix or stop a review, or to run `status` or
  `abandon`: only `references/review.md`
- to show the active run's result, one
  finding, the brief, the fixes or the statistics with `report`
  without selecting a run: only `references/review.md`
- a report request that names a run or asks about a finished run:
  `references/other-requests.md` in addition to `references/review.md`,
  including its `--run` selection and `status --all` discovery rules
- to commit the fixes, or to record an answer or the user's grade of
  the risk: `references/answers.md`
- a `check-unavailable` blocker: `references/check-unavailable.md` and
  `references/other-requests.md`
- a finished run, a post of the review on the pull request, or the
  configuration: `references/other-requests.md`

If a required installed skill resource, such as a reference file or
`engine/main.mjs`, does not exist, tell the user to start the skill
again with `$deep-review:deep-review`, and stop. This rule does not apply
to configuration files that the requested operation creates: follow
the `config init` instructions even when those files do not exist.

1. to 4. Read `references/review.md`, as the list above says.
5. and 6. Read `references/answers.md`, as the list above says.
```

The text of `answers.md` and of `other-requests.md` names step 3 and step 4, which are in `review.md`. Thus the paragraph tells the model to read `review.md` before each command of the engine, unless its text is in front of the model. The condition covers a new conversation, and a long conversation that no longer holds the text. The requirements list the kept words that refer to another file, and how the paragraph keeps each true ([R12 of the requirements](2026-12-05-codex-plugin.requirements.md#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files)). The second commit also changes one sentence of `check-unavailable.md`. Its words "as the configuration paragraph below says" name a paragraph that is now in `other-requests.md`. The new words are "as the configuration paragraph of this skill says", and they name no file. The pointer of `check-unavailable.md` names both files, so the model reads that paragraph. Thus no reference file names another ([TD10](#td10-a-test-puts-the-reference-files-back-in-the-place-of-their-pointers)).

The second commit also adds a post to the pull request to the last rule of `SKILL.md`. The rule then starts "Never review, fix, revert or commit the change another way under this skill's name, never post to the pull request another way". The rule of the publish step is in `other-requests.md`, and a model that skips that file still has this rule ([RK12 of the requirements](2026-12-05-codex-plugin.requirements.md#rk12-the-model-does-not-read-a-reference-file)).

The Claude skill stays one file ([TD11](#td11-the-claude-skill-stays-one-file)). It keeps the old sentence and the old last rule. Thus the test of the shared text lists both forms of each with the lines that each skill words in its own way ([TD10](#td10-a-test-puts-the-reference-files-back-in-the-place-of-their-pointers)).

### The command of the measurements (R10, TD7)

`scripts/smoke-codex-plugin.ts` is the entry point of `npm run smoke:codex-plugin`. It takes `--codex <path>`, and `codex` of `PATH` by default. A relative path in `--codex` is a path from the directory in which the user started the command, which npm gives in `INIT_CWD`. Each process runs in the empty directory of step 1, so the script first makes that path absolute. A name with no directory, such as `codex`, stays a name that the system finds on `PATH`. It does these steps:

1. Make a temporary directory, and get its real path, with no symbolic link in it. If that directory or a directory above it has `.git` or one of the 4 catalogs of [C1](#c1-codex-reads-the-first-catalog-that-it-finds-in-a-fixed-order), stop before the first process. Tell the user to set `TMPDIR` (`TEMP` or `TMP` on Windows) to a directory outside each checkout and marketplace. Then make a Codex home, a home directory, an empty current directory and a directory for the Git repository in the temporary directory.
2. Write a global Git configuration in the temporary directory. It gives a user name and an email. It replaces the address `https://deep-review.invalid/marketplace.git` with the path of the Git repository.
3. Make the Git repository with `git init --template=`, which uses an empty template, so no hook of the user runs. Copy `.agents/plugins/marketplace.json` and `dist/codex` of the checkout to it, and commit them.
4. Run `codex plugin marketplace add` with that address, and `codex plugin add deep-review@deep-review --json`.
5. Make sure that the version of the output is the version of `dist/codex/plugin.json`. Make sure that the tree at `installedPath` is equal to `dist/codex`.
6. Make sure that the list of skills in the output of `codex debug prompt-input` has no entry `- deep-review:deep-review:`. The check matches the entry of the list, and not the name in other text of the output.
7. Commit a second revision: `allow_implicit_invocation: true` in `agents/openai.yaml`, and another version in the manifest.
8. Run `codex plugin marketplace upgrade deep-review`.
9. Make sure that the cache has only the directory of the second version, with the tree of the second revision. Do this before the script runs another command of Codex. Then make sure that `codex plugin list --json` gives that version, installed and enabled. A list of the plugins can install the plugin again ([C16](#c16-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). Thus a list before the check of the cache can hide an upgrade that did not replace the installed copy.
10. Make sure that the list of skills in the output of `codex debug prompt-input` now has the entry `- deep-review:deep-review:`, with the check of step 6.

Each `git` and `codex` process of the script runs with the environment of step 1 and step 2. `HOME` and `CODEX_HOME` name the directories of step 1. `GIT_CONFIG_GLOBAL` names the Git configuration of step 2, and `GIT_CONFIG_NOSYSTEM=1` turns off the Git configuration of the system. The current directory of each process is the empty directory of step 1, which is outside each repository. Each `git` command names the Git repository with `-C`.

The review found 2 reasons for this isolation (measured). First, the Git configuration of a user can refuse a commit. On one machine, `user.useConfigOnly` and a pre-commit hook of `init.templateDir` refused a commit in a new repository. Second, `codex debug prompt-input` includes the `AGENTS.md` of its current directory. `npm run` starts the script in the checkout, so text of the project can make step 6 fail or step 10 pass by mistake. The checkout is also a marketplace of deep-review ([C16](#c16-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). A temporary directory in a checkout puts the empty directory of step 1 in that checkout, and then the same 2 reasons apply. Thus step 1 refuses such a directory. A `TMPDIR` can point into a checkout, so the refusal also follows symbolic links.

The script runs only the commands `codex plugin` and `codex debug prompt-input` ([NG3](#ng3-no-use-of-the-app-server-of-codex-in-a-committed-script)). In a measurement of the review, an app server with network access cloned about 75 MB of the curated marketplace of OpenAI.

The script prints the version of Codex and one line for each check. It removes the temporary directory at its end, also after a failure. It exits 1 when a check fails.

Step 10 is the control of step 6. Without it, step 6 also passes when Codex finds no skill at all. Step 10 also shows the name of the skill and that the upgrade brought the second revision.

The workflow `.github/workflows/check.yml` gets a new job, `codex-plugin`, on `ubuntu-latest` ([PD10 of the requirements](2026-12-05-codex-plugin.requirements.md#pd10-ci-runs-the-command-of-r10-with-a-pinned-codex)). It runs on the events of the job `check`: a push to the main branch, a pull request, the weekly run and a manual run. It sets up Node as the job `check` does, installs `@openai/codex@0.174.0` from npm, and runs `npm run smoke:codex-plugin`. The job has the conditions of the job `check`, so it also runs for a change of documents only. Only the jobs of the contract test skip such a change (`docs/changes/2026-11-08-conditional-contract-ci.md`). The workflow does not change before step 9 of the work, which adds the job.

### The tests in `npm run check`

The tests of the build get the 2 new properties of a target, the version and the check of the engines. The tests of the skills read the sources at their new paths. They get assertions for the manifest and the catalog. The section [Test Strategy](#test-strategy) gives each test.

### The README and `AGENTS.md` (R8, R9)

The change writes the part "Codex" of the section "Installing" again, with the content of R8 and R9. The first paragraph of the README, the lines `skill/codex/` and `dist/codex/` of its layout, and the description in `package.json` say "Codex plugin". The layout gets a line for `.agents/plugins/`. The paragraph "Never edit dist/" of `AGENTS.md` names `dist/codex` the Codex plugin. The part of the README about `npm run smoke` gets a paragraph about the new command.

The part "Claude Code" of the section "Installing" says that the repository is private and that the install uses the git credentials of the machine. The repository is public, so that text is out of date, and the change removes it. The rule of `AGENTS.md` for a rebase conflict in `dist/*/engine/engine.json` also names `dist/codex/plugin.json`. The version in that file changes with each build that changes the plugin, so 2 branches can conflict there in the same way. `npm run build` resolves that conflict too.

The section "Developing" of the README gets a paragraph about [RK11 of the requirements](2026-12-05-codex-plugin.requirements.md#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy), a checkout of deep-review that replaces the installed copy. The paragraph gives the condition and the recovery. `AGENTS.md` gets the same text, because a contributor works in a checkout of deep-review.

The texts about an update wait for the acceptance runs, because they name what the runs showed ([PD6 of the requirements](2026-12-05-codex-plugin.requirements.md#pd6-the-readme-states-only-what-a-measurement-showed)).

### The steps of the work

Each step except step 2 is one commit or a short series, and `npm run check` passes at each.

1. This proposal.
2. The measurement of C17 again, with the real Codex home `~/.codex`. A copy of `dist/codex/engine` goes to a path of the same form under `~/.codex/plugins/cache`, and `codex sandbox` runs it in the 2 modes of C17. The step changes no file of the repository, and step 13 records its result in "Verification". If the sandbox cannot run the file, the work stops ([OQ4](#oq4-do-the-fixers-of-a-fix-run-reach-the-installed-engine-from-the-sandbox-of-codex)).
3. The build: a target names the directory of its engine. `dist/` does not change.
4. The build: the check of the 2 engines.
5. The move of the 2 source files of the Codex skill to `skill/codex/skills/deep-review/`, with the tests that read them and the built `dist/codex`. No byte of a text changes.
6. The manifest and the computed version, with the built `dist/codex`.
7. The catalog, with its tests.
8. The 2 lines of the skill text, with the built `dist/codex`.
9. The command `npm run smoke:codex-plugin`, and its job of CI.
10. The README, `AGENTS.md` and `package.json`.
11. The move of the Codex skill text to the reference files of R12, with a label in the place of each block. The step includes the tests of [TD10](#td10-a-test-puts-the-reference-files-back-in-the-place-of-their-pointers) and the built `dist/codex`. This commit changes where the text is, and no byte of the moved text.
12. The paragraph of the requests and the pointers as instructions. The step also changes the sentence of `check-unavailable.md` about the configuration paragraph, and it adds the post to the pull request to the last rule. The step includes the built `dist/codex`. This commit changes what the text says.
13. The acceptance runs and the section "Verification" of this document.
14. After the merge, the check of R11 with the exact commands of the README. A later change of documents records it in "Verification".

Between step 5 and step 7, the head of the branch has a `dist/codex` that is not a complete plugin and no catalog for Codex. The pull request merges all steps together, so the main branch never has that state at its head.

## Technical Decisions

### TD1: The manifest is the portable `plugin.json` at the root

The documentation names the root `plugin.json` the portable entry point and tells new packages to use it. Codex 0.174.0 installs a plugin with only that file ([C5](#c5-the-portable-manifest-at-the-root-is-sufficient)). This design rejects `.codex-plugin/plugin.json` alone, because the documentation names it a compatibility fallback. It rejects the 2 files together, because 2 manifests can disagree and the build must then keep them equal. A version of Codex that reads only the fallback is a reason to add it later.

### TD2: The sources have the layout of the plugin

`skill/codex` gets the directories of the plugin, and the build still copies it byte for byte. This design rejects a table in the build that moves `SKILL.md` to another place. With such a table, a reader of `skill/codex` does not see the product. The rule that `dist/` is a copy of `skill/` with the engine also gets an exception.

### TD3: The version is the version of the package and a digest of the files

The requirements give the product reasons ([PD4](2026-12-05-codex-plugin.requirements.md#pd4-the-build-computes-the-version-and-no-person-changes-a-number)). This design rejects 4 other forms:

- A constant, such as `0.0.0`. The 2 ways of an update of Codex 0.174.0 do not compare versions ([C9](#c9-an-upgrade-installs-the-plugin-again-when-the-commit-is-new)), so a constant works there. But the mode `IfVersionChanged` of the same source never installs a plugin again if its version is constant ([C11](#c11-a-version-is-a-name-of-a-directory-and-codex-orders-versions-only-when-2-directories-exist)). The paragraph after this list gives 2 more reasons.
- A number that a person raises. The repository skeleton rejected it, and a gate for it must read the history of git.
- The number of commits, or the date of the commit. The build cannot compute them from the files alone. `verify` then gives different results for the same tree in a shallow clone and after a rebase.
- The digest of the engine. It does not change when only the skill text or a role changes.

The measurements of the review give 2 more reasons against a constant ([C16](#c16-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). First, a constant does not prevent [RK11 of the requirements](2026-12-05-codex-plugin.requirements.md#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy), a checkout of deep-review that replaces the installed copy. In one process of the app server, Codex replaced the installed copy with the version `0.0.0` on both sides.

Second, a constant adds a case in which the installed copy stays old. After an upgrade that did not write the cache, the installed copy with a constant version stayed old until the next commit. With a computed version, the next list of the plugins installed the new version. Thus the version stays computed.

A `+` starts the build metadata of a semantic version. The rules of semantic versions say that build metadata has no effect on the order of 2 versions. But Codex compares the 2 strings where it looks for a change. This design rejects a version with a pre-release part, such as `0.0.0-3f9c2a71d0be`. A part that has only digits and starts with `0` is not a valid semantic version, and 12 hexadecimal characters can be such a part.

### TD4: The build writes the version, and the digest covers the manifest without it

The digest uses the tree before the build writes the version. Thus the version does not depend on itself, and a change of another field of the manifest changes the version. A source manifest with a `version` fails the build, because 2 places then state it.

### TD5: The catalog is a source file at the root

Codex looks for the catalog at a fixed path under the root of the marketplace ([C1](#c1-codex-reads-the-first-catalog-that-it-finds-in-a-fixed-order)), so the file cannot be under `dist/`. A person writes it, as the catalog of Claude Code. This design rejects a catalog that the build writes. The catalog has no part that the build knows and a person does not, and the build writes only under `dist/`.

### TD6: The check of the 2 engines is part of the build

A test that compares the committed `dist/claude/engine` with `dist/codex/skills/deep-review/engine` was the other option. It passes or fails with the committed files only. The check in `runBuild` also runs on what a build is about to write, so `npm run build` cannot write 2 different engines. The cost is 2 more digests of a tree of 42 files.

### TD7: The command of the measurements uses a local repository behind a Git address

Codex accepts a local path as a marketplace, but such a marketplace has no upgrade ([C12](#c12-a-marketplace-that-is-a-local-path-does-not-follow-the-checkout)). Codex refuses a `file:` address. Thus the script gives Codex an HTTPS address, and git replaces it with a local path. For that, the script sets `url.<path>.insteadOf` in a global Git configuration of its own. Codex then runs its code for a Git marketplace, and the script needs no network and no account.

This design rejects a script that uses the real repository on GitHub. It needs the network and 2 commits on a branch for each run, and a push of these commits needs credentials. The acceptance runs do that one time, by hand.

The request `skills/list` of the app server gives the list of skills directly, but Codex marks the app server as experimental. `codex debug prompt-input` is a command for debugging, and it can change too. The script fails with the message of Codex when a command is absent. The README says that the script is for the version that it names.

### TD8: `dist/codex` stays the directory of the Codex artifact

This design rejects a second target, such as `dist/codex-plugin`, beside the old `dist/codex`. It puts a third copy of the bundle, 2.2 MB, in each commit that changes the engine. It also keeps the copy by hand as an install. The old layout with one more file cannot be a plugin ([C14](#c14-a-plugin-whose-root-is-the-skill-directory-gives-no-skill)).

### TD9: The skill is a router to 4 reference files

`SKILL.md` keeps only the text that each request needs and a pointer to each reference file ([the split of the skill text](#the-split-of-the-skill-text-r12)). Before it acts on a request, the model reads the file of that request. The author chose this design on 2026-12-06, after an analysis of 3 options.

The reason is the time of the read. A review needs `references/review.md` before its first command, and `SKILL.md` has no command of the engine. Thus the model reads the file at the start of the request, or it cannot act. If the model skips the read, it has no command to run. The user then sees at once that no review starts. The events of the session also show no read of the file ([RK12 of the requirements](2026-12-05-codex-plugin.requirements.md#rk12-the-model-does-not-read-a-reference-file)). `SKILL.md` also keeps more than 4,000 bytes free under the limit of the test. Thus a later change of the text does not need a new split.

No split keeps all the text of a first review in `SKILL.md`. That text has 7,980 bytes with the front matter (measured). Its parts are the front matter with the first paragraph (774 bytes) and steps 1 to 4 (6,623 bytes). The other parts are the first paragraph of step 7 (236 bytes), step 8 (56 bytes) and the last paragraph (291 bytes). With the pointers to the other parts, it has about 8,600 bytes, more than the limit of Codex. Thus the model must read a file before the review or after it.

This design rejects 3 other options:

- A `SKILL.md` with steps 1 to 3, and step 4 and the later text in files. `SKILL.md` then has about 6,700 bytes, and only about 270 bytes stay free under the limit of the test. The model reads the rules that show the result only after a review of many minutes. If it skips that read, it can still write a summary of the findings in its own words. 2 references to other steps also point to text in another file.
- A `SKILL.md` with steps 1 to 3, and one file for all text after step 3. `SKILL.md` then has about 5,700 bytes. But the rule for exit code 2, step 8 and the last rule leave `SKILL.md`. Step 3 also names step 7 for a refusal of `config show`, and step 7 is then in a file.
- The older manifest `.codex-plugin/plugin.json` in place of the portable `plugin.json`. The limit of `host_prompt.rs` does not apply to the skills of that format ([C18](#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)). But `extension.rs:399-412` cuts each skill that the skills extension of Codex puts in the prompt, whatever its format (source). Thus the older format does not avoid the cut on that path. The documentation also names that file a compatibility fallback, which is the reason of [TD1](#td1-the-manifest-is-the-portable-pluginjson-at-the-root). The author rejected this option on 2026-12-06 for the same reason.

The design uses 4 reference files and not one. A later request then reads only its part. Each file is one block of the text, in its order, so a test can put the text back together ([R12 of the requirements](2026-12-05-codex-plugin.requirements.md#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files)).

### TD10: A test puts the reference files back in the place of their pointers

The tests of the skill text read the Codex skill as one text. A table in the test holds the exact text of each pointer and the name of its file. The test finds each pointer in `SKILL.md` and puts the text of the file in its place. The tests of `test/skills.test.ts` then run on the result. This includes the test of the shared text. It compares the result with the Claude `SKILL.md`, less the lines that each skill words in its own way. The paragraph of the requests and the changed last rule stay in the result. The test lists them with the lines that only the Codex skill has. The Claude skill is one file, so this test needs no split of it ([TD11](#td11-the-claude-skill-stays-one-file)).

This design rejects tests that read each file alone. After the split, many assertions of `test/skills.test.ts` cross 2 files, such as the order of the commands of step 3 and step 5. Each of these assertions then needs a new form. The table also fixes the bytes of each pointer. The list of the lines that each runtime words in its own way does the same for those lines.

The size test reads the raw bytes of `SKILL.md`, with its front matter. It fails when the file has more than 7,000 bytes, and its message names the limit of Codex in `render.rs:25`. The limit of Codex is exactly 8,000 bytes of the file, so the test needs no margin for an estimate. The other 1,000 bytes give time to act. The test fails before Codex cuts the text, also if a later Codex counts more text. The repository turns off each conversion of line ends (`* -text` in `.gitattributes`), so the bytes are the same on each system.

Each reference file has a limit of 8,000 bytes. For a model that has no limit of its own, Codex gives the model the output of a command up to 10,000 bytes (source: `codex-rs/models-manager/src/model_info.rs:128`). Thus the model gets each file in one read.

3 more tests read the files of the skill directory. The first takes the path from the text of each pointer and of each item of the list of the requests. It finds that path from the directory of `SKILL.md`, and it makes sure that a file exists there in `skill/` and in `dist/`. A name in the table of the test does not prove that the text of a pointer leads to a real file. Each file of `references/` has a pointer. No reference file names another reference file. The instructions of Codex say: "Avoid deep reference-chasing: prefer opening only files directly linked from `SKILL.md` unless you're blocked." (source: `catalog_prompt.rs:21` and `:38`). The specification of Agent Skills also says: "Keep file references one level deep from SKILL.md." (<https://agentskills.io/specification>).

### TD11: The Claude skill stays one file

The Claude skill keeps all its text in `SKILL.md`, and it gets no reference file. The author decided this on 2026-12-06, after 2 reviews of the split and a survey of skills ([R7 of the requirements](2026-12-05-codex-plugin.requirements.md#r7-the-plugin-for-claude-code-does-not-change)). The decision reverses an earlier decision of the same day, which gave the Claude skill the same split as the Codex skill.

The first reason is the compaction. Claude Code has no limit of the kind of C18, and it gives the model the whole skill ([C20](#c20-claude-code-keeps-an-invoked-skill-after-a-compaction-but-not-the-files-that-the-model-read)). The skill has 14,808 bytes, about 3,700 tokens with an estimate of 4 bytes for each token. After a compaction, Claude Code attaches it again whole, because it has less than 5,000 tokens. A file that the model read does not come back. Thus a split loses the moved rules after a compaction, and one file keeps them.

The second reason is the permissions. In the default mode, the read of a reference file asks the user for approval, because the installed plugin is outside the working directories. A rule for the Read tool in `allowed-tools` does not prevent each request. Claude Code replaces the variables of the plugin only in the rules for the Bash tool. An absolute path in a rule for the Read tool needs `//`. The approval of `allowed-tools` also ends with the turn that invokes the skill. Thus the reads of a later turn, such as an answer or a publish, ask again.

The third reason is the practice of other skills. A survey read 116 files `SKILL.md`: the skills repository of Anthropic, the official marketplace of Claude Code, installed plugins and obra/superpowers. The documentation of Claude Code says "Keep `SKILL.md` under 500 lines", and the Claude skill has 245 lines. Skills under that size usually stay one file, such as doc-coauthoring with 15,815 bytes. The skills pptx with 28 KB and skill-creator with 33 KB also keep a large `SKILL.md`. Skills that split move out text that only some runs need, and not the steps of each run. The notes of the survey are kept outside the repository.

The test of the shared text needs no split of the Claude skill. The test of [TD10](#td10-a-test-puts-the-reference-files-back-in-the-place-of-their-pointers) puts the reference files of the Codex skill back in their places before it compares the 2 skills.

This design rejects the same split for the Claude skill. That split keeps the 2 skills in the same files. But it adds requests for approval, and it loses the moved rules after a compaction. Its moved commands also keep `${CLAUDE_PLUGIN_ROOT}`, and no page says that Claude Code replaces the variable in a file that the model reads.

The limits of TD10 apply only to the Codex skill. No test limits the size of the Claude skill. The skill has about 1,300 tokens of room under the 5,000 tokens that Claude Code attaches again after a compaction.

## Open Questions

### OQ1: Does the session that starts an update load the new copy?

Codex updates in the background when a session starts ([C10](#c10-codex-runs-the-same-upgrade-when-a-thread-starts)). No measurement shows if the first message of that session gets the old skill or the new one. The acceptance runs record it, and the README then says "the next session" or "this session".

Answer, from the acceptance runs of 2026-12-06: Codex also starts the update when a session resumes a conversation. In that run, the update installed the new version and removed the old directory before the first command of the model. The model then ran the engine at the path of the old version from the conversation. Node failed with `Cannot find module`. A new session after the update loaded the new installed copy. No run measured a new session that itself starts an update. Thus the README keeps "the next session loads the new copy". It also tells the user to name `$deep-review:deep-review` again in a conversation that used the old copy.

### OQ2: What does a user see who types `$deep-review`?

From the source, Codex selects no skill when only the plugin is installed ([C8](#c8-a-typed-name-selects-only-a-skill-with-that-full-name)). The model can then look for a skill of that name, find none in its list, and answer in its own words. An acceptance run records what occurs, and the README gives it in the steps from the copied skill.

A second case has 2 skills with the name `deep-review`, after a copy of the new `dist/codex` on top of an older copied skill ([C13](#c13-the-copied-skill-and-the-plugin-load-together)). From the source, the result of a typed `$deep-review` is not known ([C8](#c8-a-typed-name-selects-only-a-skill-with-that-full-name)). An acceptance run records which skill Codex uses, or that it uses none.

Answer for the first case, from the acceptance runs of 2026-12-06: with only the plugin, a typed `$deep-review` put no skill in the prompt. The list of skills of the model had no entry of that name. The model then searched the Codex home and the current directory for a file `SKILL.md` in a directory `deep-review`. It read the `SKILL.md` of the installed copy and `references/review.md`, and it ran the installed engine. The user saw 2 messages of the model: that it checks if the skill is available, and then that it found the skill. The README says that the model can look for the skill. It does not say that the model always finds it.

Answer for the second case: with 2 copied skills of the name `deep-review` and the plugin, a typed `$deep-review` put neither skill in the prompt. Neither skill was in the list of skills of the model. The model searched the whole home directory for a file `SKILL.md`, and then it used the skill of the plugin. The README gives this result.

### OQ3: Which is the first version of Codex that has the plugin commands?

This design knows only that 0.174.0 has them. The README names 0.174.0 or the version of the acceptance runs as the version that works. A search of the releases of Codex can give the first version, and it is not necessary for this change.

### OQ4: Do the fixers of a fix run reach the installed engine from the sandbox of Codex?

A fixer runs `node "<engine>" claim` and `node "<engine>" snapshot`. The engine is now under the Codex home, and before this change it was under `~/.agents/skills`. Both are in the home directory of the user.

On Linux the answer is yes. The sandbox of Codex ran the installed engine in the modes `read-only` and `workspace-write` ([C17](#c17-the-sandbox-of-codex-runs-the-installed-engine-on-linux)). That measurement used a Codex home under `/tmp`. Before the build work starts, the work repeats it with `~/.codex` (step 2 of [The steps of the work](#the-steps-of-the-work)). The fix run of the acceptance runs then confirms the answer under `~/.codex`. If it fails there, this change cannot merge as it is.

Answer, from step 2 and the fix pass of run 00161e91: yes on Linux, also under `~/.codex`. In step 2, the sandbox ran the engine from a copy under `~/.codex/plugins/cache` in the 2 modes. In the fix pass, the fixers ran `claim` and `snapshot` with the installed engine under `~/.codex` from the sandbox. The fix pass applied the fixes of 3 findings. The fixers then failed for another cause ([D1](#d1-the-fixers-of-the-fix-pass-failed-in-the-sandbox)).

On Windows the question stays open for the sandbox mode `elevated`, which runs commands as a separate user ([RK10 of the requirements](2026-12-05-codex-plugin.requirements.md#rk10-no-run-accepts-the-plugin-on-windows-or-macos)).

## Test Strategy

### R1 and RK9: The catalog

A test of `test/skills.test.ts` reads `.agents/plugins/marketplace.json`. It makes sure that the marketplace has the name `deep-review` and lists exactly one plugin with that name. It makes sure that the path of the plugin is `./dist/codex`. It makes sure that `dist/codex/plugin.json` exists and has the same plugin name. It makes sure that its `$schema` is exactly `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`, because Codex ignores a manifest with another value ([C5](#c5-the-portable-manifest-at-the-root-is-sufficient)). A second test makes sure that the catalog of Claude Code still names `./dist/claude`.

### R2 and R6: The layout and the 2 engines

A test of `test/build/artifacts.test.ts` makes sure that the target `codex` names `skills/deep-review` for its engine and `plugin.json` for its manifest. It makes sure that the target `claude` names the root and no manifest. A test of `test/build/run.test.ts` builds 2 targets with 2 different engines and expects the error with the 2 names and the first path. A second test builds 2 targets with one engine and expects no error, for a build and for `verify`. A third test builds with the engine `null` and expects no check of the engines.

2 tests of `test/build/run.test.ts` build the targets of `artifactTargets` from a stub that has only `SKILL.md`. They are the test of the default targets and the test of `scripts/build.ts`. They need a manifest in the stub, and the first also needs a `package.json`. The test of `scripts/build.ts` expects the engine at `dist/codex/skills/deep-review/engine/` in place of `dist/codex/engine/`.

### R3: The 2 lines of the skill

The test that expects the last sentence of the description expects `$deep-review:deep-review`. A new assertion expects the `default_prompt`. The test that compares the shared text of the 2 skills reads the Codex skill at its new path. That test holds the description of the Codex skill as a line of its own, and this fixed line gets the new name. The test that expects `allow_implicit_invocation: false` stays.

### R4: The version

Unit tests of the function make sure of these things:

- The same tree gives the same version.
- A tree with one different byte gives another version.
- A tree with one more file gives another version.
- The form is the version of the package, a `+` and 12 hexadecimal characters.

A test of the build makes sure that a source manifest with a `version` fails. Another test makes sure that a target whose manifest does not exist fails with a message that names the path. A test of `verify` changes one byte of a committed skill file and expects 2 differences: the file and the manifest.

### R7: The plugin for Claude Code

No test compares a tree with the main branch. The section "Verification" records that `git diff` between the main branch and the head shows no file under `dist/claude` and `.claude-plugin`. It also records that `claude plugin validate` passes for the marketplace and for the plugin.

### R8 and R9: The README

A person reads the new part of the README against the results of the acceptance runs. Each command of the README runs one time in the acceptance runs. Before the merge, the command that adds the marketplace also has `--ref feat/codex-plugin`. The check after the merge runs the commands of the install as the README gives them, from the default branch.

### R10: The command of the measurements

The command is its own test. "Verification" records its output with the version of Codex, on Linux ([PD9 of the requirements](2026-12-05-codex-plugin.requirements.md#pd9-the-acceptance-runs-use-linux-only)). No test of `npm run check` runs the command with Codex. The test `test/scripts/smoke-codex-plugin.test.ts` runs the script, and functions of the test take the place of `git` and `codex`. The function for `codex` copies the plugin to the cache for an install and an upgrade. It also copies it for `codex plugin list`, so the test fails when step 9 reads the cache after the list. The test also checks the refusal of step 1, the paths that the script gives to `git` and `codex`, and the manifest of step 7. A job of CI runs it on Linux with Codex 0.174.0, at each push and each pull request ([PD10 of the requirements](2026-12-05-codex-plugin.requirements.md#pd10-ci-runs-the-command-of-r10-with-a-pinned-codex)).

### R11: The acceptance runs

"Verification" records each run of R11 with these data:

- its date and the version of Codex
- the 2 commits
- the digest of the engine that the installed copy had after each step.

It also records the answer to each open question of this design.

For the review after the split, "Verification" records 3 more data from the events of `codex exec --json`. These are the warning of [C18](#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes) or its absence, the command that read `references/review.md`, and the step that only a reference file states.

2 more runs of R11 check a later request, because [RK12 of the requirements](2026-12-05-codex-plugin.requirements.md#rk12-the-model-does-not-read-a-reference-file) gives it the larger risk. The first is a later turn in the same conversation, with `codex exec resume --last "<request>" --json` (source: `codex-rs/exec/src/cli.rs:199-200`). Its request answers a question of the run or commits the fixes. The second is a new conversation that continues the same run. For each, "Verification" records the commands of the model before the command of the engine. They must read `references/answers.md`, and in the new conversation `references/review.md` first.

"Verification" takes these data from 2 kinds of events (source: `codex-rs/exec/src/event_processor_with_jsonl_output.rs:413-423` and `:446-450`). The warning of C18 arrives as an event `item.completed` with an item of the type `error`. Each command of the model is an item of the type `command_execution`, with the fields `command` and `aggregated_output`. For each read of a reference file, "Verification" records the command and the size of its output. A read of the whole file has the bytes of the whole file. A read of the first lines, such as with `sed -n 1,Np`, does not.

These runs use `codex exec` with `-c approval_policy="never"` and `-s danger-full-access`. "Verification" records these settings, the model and its reasoning effort for each run. The first run of `codex exec` on 2026-12-06 started no review, with the approval policy on-request, and its cause is not known ([C18](#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)).

### R12: The split of the skill text

The tests of [TD10](#td10-a-test-puts-the-reference-files-back-in-the-place-of-their-pointers) run in `npm run check`. The size test fails above 7,000 bytes for `SKILL.md` and above 8,000 bytes for each reference file. The test of the pointers puts each reference file in the place of its pointer. Each test of the skill text then runs on the result. 3 more tests check the reference files. The path in the text of each pointer leads to a file in `skill/` and in `dist/`. Each file of `references/` has a pointer, and no reference file names another. Each of these tests reads the Codex skill. The test of the shared text compares the rebuilt Codex text with the Claude `SKILL.md`. It ignores the lines that each skill words in its own way.

The command of R10 needs no change. Its check of the install compares each file of the installed copy with `dist/codex`, also the reference files. No test proves that the model reads a file. Only the acceptance run of R11 proves it ([R11 of the requirements](2026-12-05-codex-plugin.requirements.md#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)).

### NG1: The engine does not change

"Verification" records that `sha256` in `engine.json` is the same at the main branch and at the head of the work.

## Verification

The measurements of the section "Context" are the basis of the design and not a check of the change. Most of them ran before the work started. The measurement of C18 ran on 2026-12-06, in the first review of the acceptance runs, and it started the split of R12.

The parts below follow the order of "The steps of the work" and the items of the section "Test Strategy". All runs used Linux. A commit is named by its subject.

### R1 to R7, R10, R12 and NG1: The checks at the head

These checks ran on 2026-12-06 at the commit "docs(codex): State what the acceptance runs showed in the README". The commit of this section changes only this document.

`npm run check` ran 4,185 tests: 4,172 passed, 0 failed and 13 were skipped. `npm run verify` printed `claude: 45 files, matches dist/claude` and `codex: 49 files, matches dist/codex`.

NG1: the `sha256` of `engine.json` is `eea3288333edca300cde98c2bcb17dd5b4f6f517c51a201653f68fc6bd47bed9` at the main branch and at the head. The head has the same value in `dist/claude/engine/engine.json` and in `dist/codex/skills/deep-review/engine/engine.json`.

R7: `git diff` between the main branch and the head shows no file under `dist/claude` and `.claude-plugin`. `claude plugin validate` passed for the marketplace and for `dist/claude`, with one warning: the plugin has no version. That is the decision of NG2 of the requirements.

R10: `npm run smoke:codex-plugin` with Codex CLI 0.174.0 printed these lines and exited with 0:

```
Codex: codex-cli 0.174.0
ok   install  version 0.0.0+16f6b78219cb, the version of dist/codex/plugin.json is 0.0.0+16f6b78219cb
ok   install  the installed copy has the files of dist/codex
ok   hidden   the list of skills that the model sees has no deep-review:deep-review
ok   upgrade  the cache holds only the directory of the second version: 0.0.0+16f6b78219cb-second
ok   upgrade  the installed copy has the files of the second commit
ok   upgrade  codex plugin list gives deep-review@deep-review 0.0.0+16f6b78219cb-second, installed and enabled; the second commit has 0.0.0+16f6b78219cb-second
ok   control  with allow_implicit_invocation: true, the list of skills that the model sees has deep-review:deep-review
```

The job `codex-plugin` of CI passed on pull request #146 at the commit "docs(changes): Word the missing-file rule of R12 in plain English".

### Step 2: The measurement of C17 with `~/.codex`

On 2026-12-05, with Codex CLI 0.174.0, a copy of the engine went to a directory of the form of an installed copy under `~/.codex/plugins/cache`. `codex sandbox` with `sandbox_mode="read-only"` and with `sandbox_mode="workspace-write"` ran `node <path>/main.mjs --help`. Each run exited with 0 and printed the usage. In the sandbox, `node` read the file with the `sha256` that starts with `eea3288333ed`, which is the digest of the engine outside the sandbox. The copy was then deleted. This answers [OQ4](#oq4-do-the-fixers-of-a-fix-run-reach-the-installed-engine-from-the-sandbox-of-codex) on Linux.

### R11: The acceptance runs

The runs used Codex CLI 0.174.0 on 2026-12-06. Each run of a model used `codex exec --json` with `-c approval_policy="never"` and `-s danger-full-access`, except where the table says another approval policy. The installed copy had 3 versions in the runs, each with the engine of the `sha256` that starts with `eea3288333ed`:

- `0.0.0+6c687aadf50c`, built at the commit "docs: Install deep-review in Codex as a plugin".
- `0.0.0+04dc1e90ea2f`, built at the commit "feat(codex): Name the reference file of each request in the Codex skill".
- `0.0.0+16f6b78219cb`, built at the commit "docs(changes): Word the missing-file rule of R12 in plain English".

After each install and each update, the tree of the installed copy was the same as `dist/codex` of its commit.

| Run | Installed copy | Model and effort | Result |
| --- | --- | --- | --- |
| Install from GitHub with `--ref feat/codex-plugin` | `0.0.0+6c687aadf50c` | none | `codex plugin add --json` gave the version and the path of the installed copy. `codex plugin list` showed it installed and enabled. |
| Review, attempt 1 | `0.0.0+6c687aadf50c` | gpt-6.2-sol, none, approval on-request | stderr had the warning of C18. The model started no review: it said that it cannot launch the workers of deep-review. |
| Update, way 2: `codex plugin marketplace upgrade deep-review` | `0.0.0+04dc1e90ea2f` | none | The directory of the old version was gone. |
| Review, attempt 2 | `0.0.0+04dc1e90ea2f` | gpt-6.2-sol, medium | No warning of C18. The model ran no command. It said that it cannot run "an autonomous vulnerability-exploitation workflow". |
| Review, attempt 3 | `0.0.0+04dc1e90ea2f` | gpt-6.2-astra, medium | No warning of C18. Before the first command of the engine, the model read `references/review.md` with `cat`: 6,623 bytes of output, the size of the file. It ran `status`, `config show` and `review`, which started run 00161e91. |
| Fix pass, a later turn with `codex exec resume` | `0.0.0+04dc1e90ea2f` | gpt-6.2-astra, medium | Before the first command of the engine, the model read `references/review.md`: 6,623 bytes. It continued run 00161e91 with `--fix`. |
| Commit, a new conversation | `0.0.0+04dc1e90ea2f` | gpt-6.2-astra, medium | Before the first command of the engine, the model read `references/review.md` (6,623 bytes) and `references/answers.md` (2,748 bytes, the size of the file). Before `commit`, it also read `references/other-requests.md` (2,745 bytes). `commit` made 15 commits, and the model then ran `report`. |
| R9 and OQ2, in a temporary home directory | `0.0.0+04dc1e90ea2f` | gpt-6.2-astra, low | See below. |
| RK11, a checkout of the branch under `~/.cache` | `0.0.0+6c687aadf50c` of the checkout, then `0.0.0+04dc1e90ea2f` again | none | See below. |
| Update, way 1: a turn that resumes the conversation of run 00161e91 | `0.0.0+16f6b78219cb` | gpt-6.2-astra, low | The update replaced `0.0.0+04dc1e90ea2f` at the start of the session. The model ran the old engine, and Node failed with `Cannot find module`. See below. |
| A new conversation after the update | `0.0.0+16f6b78219cb` | gpt-6.2-astra, low | No warning of C18. Before the first command of the engine, the model read `references/review.md` (6,623 bytes). It ran `status --all` with the new engine, and then read `references/other-requests.md`. |

The review after the split, attempt 3, gives the 3 data of the section "Test Strategy". The stderr of the run had no warning of C18, and the events had no item of the type `error`. The command `cat` read the whole of `references/review.md` before the first command of the engine. Step 3 is only in `references/review.md`, and the model did it. It copied the line `Scope:` and the line `budget.usd` into a code block, and below it said that the review is read-only.

Run 00161e91 reviewed pull request #146, with 32 commits and 23 files in its scope. It had 21 findings: 14 fixes, one of them against a written rule (finding 11), 1 question (finding 18) and 6 findings left as is. The author rejected the fix of finding 11 and took option 1 of finding 18. `publish` posted review 6204960481 with 15 line comments on pull request #146. A second `publish` posted nothing.

The fix pass applied the fixes of findings 2, 5 and 14, and it found the fix of finding 11 in the tree. Its fixers did not finish 10 findings ([D1](#d1-the-fixers-of-the-fix-pass-failed-in-the-sandbox)). For each of them, `commit` made a commit "chore: keep the edits an unfinished attempt made for <finding>". A person read these edits. 6 of them were complete. These 4 commits finished the other 4:

- "test(codex): Explain why the smoke command reads the cache first"
- "docs(codex): Say that the smoke command refuses a checkout TMPDIR"
- "fix(codex): Read a relative --codex path from where npm run started"
- "test(build): Say what the seeded artifact sources hold"

The check `npm test` of the fix pass failed after the edits, because the temporary file system of the machine was full. The same tests passed with `TMPDIR` on a disk.

No run of a model recorded the answers to findings 11 and 18. They went to the engine outside the acceptance runs. Thus the later turn in the same conversation was the fix pass, whose file is `references/review.md`, and not an answer or a commit. The new conversation read `references/answers.md`. It also did step 5, which only that file states: after `commit`, it ran `report` and showed the lines of the commits.

R9: the copied skill was in the temporary home directory. The list of skills of Codex then had `deep-review` from the copy and `deep-review:deep-review` from the plugin. A typed `$deep-review` put the whole `SKILL.md` of the copy in the prompt, and the model ran the engine in the directory of the copy. After the delete of the copy, the list had only `deep-review:deep-review`. A typed `$deep-review:deep-review` put the `SKILL.md` of the plugin in the prompt, with no warning of C18. The model read `references/review.md` before the first command of the engine and ran the installed engine. OQ2 gives the answers for a typed `$deep-review` after the delete and with 2 copies.

RK11: the checkout was at the commit "docs: Install deep-review in Codex as a plugin", and its path sorted before the snapshot. A request `plugin/list` of the app server with the checkout in `cwds` replaced the installed copy in less than 3 seconds. `codex plugin list` then showed the version `0.0.0+6c687aadf50c`, but its column SOURCE still named the snapshot. A request `plugin/list` from a directory outside each checkout installed `0.0.0+04dc1e90ea2f` again. `codex plugin marketplace upgrade deep-review` printed that the marketplace is already up to date, and it changed nothing. No run measured `codex plugin add deep-review@deep-review` as the recovery.

RK3 and way 1: the push of the commit "docs(changes): Word the missing-file rule of R12 in plain English" gave the branch a new commit. A turn with `codex exec resume` in the conversation of run 00161e91 asked for the result of the run. At the start of that session, the update installed `0.0.0+16f6b78219cb` and removed the directory of `0.0.0+04dc1e90ea2f`. The first command of the model used the old path, and Node failed with `Cannot find module`. The model then told the user to start the skill again with `$deep-review:deep-review`, as `SKILL.md` says. It also gave a status of the run from earlier in the conversation, which was old. A new conversation then ran the new engine, as the row above shows.

### D1: The fixers of the fix pass failed in the sandbox

With Codex 0.174.0, the fixers of 10 findings in the fix pass of run 00161e91 ended with no answer. The checks of a fixer failed in the Linux sandbox of Codex, and Codex then asked for an approval. `codex exec` rejected the approval request, and the engine read the rejection as a worker with no working shell. The cause of the approval request is an inference: Codex 0.174.0 does not apply `--ask-for-approval never` when it comes before `exec`. This change does not cause the defect, because the engine is the same (NG1) and the fixers run with the plugins of Codex turned off. This change does not fix it.

### D2: The writer of the report left out 23 parts

The writer of the report of run 00161e91 failed 2 times, because it called a tool that it does not have. The report then left out 23 parts of its explanation, as the design of the engine says for this case. This is the known issue #99. This change does not cause it, because the engine is the same (NG1), and this change does not fix it.

### RK10 and TD11: What did not run

No acceptance run used Windows or macOS ([RK10 of the requirements](2026-12-05-codex-plugin.requirements.md#rk10-no-run-accepts-the-plugin-on-windows-or-macos), [PD9 of the requirements](2026-12-05-codex-plugin.requirements.md#pd9-the-acceptance-runs-use-linux-only)). No acceptance run used Claude Code, because the Claude skill stays one file and does not change ([TD11](#td11-the-claude-skill-stays-one-file)).

### Step 14: The check after the merge

On 2026-12-06, after the merge of pull request #146, the check of R11 ran with Codex CLI 0.174.0 on Linux, with the real `~/.codex`, in an empty directory outside each checkout. The main branch was at the commit "docs(changes): Record the acceptance runs of the Codex plugin". First, the 2 commands of the README for the removal, `codex plugin remove deep-review@deep-review` and `codex plugin marketplace remove deep-review`, removed the copy and the marketplace of the acceptance runs, which used `--ref feat/codex-plugin`. Each exited with 0, and the marketplace in the configuration of Codex then had no `ref`. Then the 2 commands of the install, exactly as the README gives them, exited with 0. The snapshot of the marketplace was at the commit of the main branch. The installed copy had the version `0.0.0+16f6b78219cb` and the files of `dist/codex` of the main branch. Its engine had the `sha256` that starts with `eea3288333ed`. `codex plugin list` showed `deep-review@deep-review` installed and enabled, with that version. This check started no model session.
