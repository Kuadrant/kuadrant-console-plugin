# Releasing kuadrant-console-plugin

Minor releases are tagged on `main`; patches are tagged on `release-X.Y`.
Both require a reviewed release PR merged into the selected branch.
Version changes go through a pull request and CI; the release step never creates
commits. It creates the matching `release-X.Y` branch in
`Kuadrant/kuadrant-console-plugin` at the signed release tag's commit if missing.
Existing release branches keep their current heads; backports go through PRs.

There are two publication points:

1. A signed annotated Git tag fixes `vX.Y.Z` to a reviewed commit.
2. A GitHub Release publishes generated notes for that existing tag.

The tag push triggers `build-push.yaml`, which builds and pushes the
`kuadrant-console-plugin` container image to
[Quay.io](https://quay.io/repository/kuadrant/console-plugin?tab=tags).

Use the guarded Claude command for the happy path. The manual steps below are
the equivalent fallback and are also useful when diagnosing a failed release.

## Maintaining release streams

### New console generation

If a console release changes a shared-module major:

1. Land compatible prerequisites before the SDK bump.
2. Cut a branch for the outgoing generation. Give each stream a distinct
   `consolePlugin.version`.
3. Bump the SDK, React and React Router together. Set the new `pluginAPI` floor
   and `latestSupportedOpenshiftVersion`.
4. Test against a real cluster. Federation failures do not appear in
   `yarn build`.

Before merging, check that CI, image tags, Quay cleanup and the release process
cover both branches. Update the local console image and README matrix as well.

### Operator image selection

The Kuadrant operator reads `ClusterVersion/version.status.desired.version`,
maps it to a `RELATED_IMAGE_*` value, and updates the plugin Deployment. These
image values also appear in the OLM bundle's `relatedImages`, so `oc-mirror` can
find them.

This mapping first handled the PatternFly 5/6 split. For each new console
generation, add the OCP range and an immutable plugin image to the operator's
release configuration, OLM bundle and Helm chart. Test the boundary and the
cluster-upgrade path. The 4.22 work is tracked in
[Kuadrant/kuadrant-console-plugin#737](https://github.com/Kuadrant/kuadrant-console-plugin/issues/737).

### SDK and shared modules

Use the `X.Y-latest` SDK dist-tag for the target console generation. Wait for GA
before adopting a new generation; prerelease peer ranges can still change.

The console supplies shared modules at runtime. A dependency bump in this repo
changes the build and lockfile, not the code running in the console. If the SDK
peer range excludes a fixed version needed for scanning, widen it with a patch
under `.yarn/patches`. Check the version shipped by the console separately.

### Backports

Target the `release-X.Y` branch matching the release that needs the fix, using
a PR with a `[backport]` title. The existing streams are `release-v0.1.5`,
`release-0.3`, `release-0.4`, `release-0.6` and `release-0.7`; `main` develops
the next release. Each operator release line, and the RHCL release built from
it, ships [more than one of them](docs/versioning.md#operator-image-environment-variables).

`release-0.6` maintains the v0.6 SDK 1.x / React 17 build used on OCP 4.20–4.21.
`release-0.7` maintains the v0.7 SDK 4.22 / React 18 build. Keep React 18,
React Router 7 and SDK 4.22-dependent changes out of the older streams.

Check that the target branch contains the affected feature and is missing the
fix before cherry-picking. Review and test each backport against its target
branch; the streams have different features and test suites.

Dependabot updates `main` only, so each stream can hold a different version of
the same dependency. Assess a dependency advisory against the `yarn.lock` of
every release branch still shipped, not `main`, and open one PR per affected
branch.

### Maintenance branches

Every minor release needs a `release-X.Y` branch before preparing the next minor
on `main`. The release step creates it at the verified tag commit if absent and
retains any existing branch. See the
[manual branch creation step](#3-ensure-the-upstream-release-branch-exists).
Patch release PRs and their backports target this maintenance branch.

The guarded command below handles `main` and `release-X.Y`.
`release-0.3` and `release-0.4` lack the
`unit` and `e2e-smoke / e2e-rbac` checks; releasing from them requires a
separately reviewed release plan.

## Prerequisites

- Push access to `Kuadrant/kuadrant-console-plugin`
- A signing key configured for `git tag -s`
- `git`, `gh`, and `node`
- A human GitHub login stored by `gh auth`

Do not set `GH_TOKEN` or `GITHUB_TOKEN` while creating the GitHub Release. Those
environment variables take precedence over the account stored by `gh auth`.
Confirm the human identity before releasing:

```shell
gh auth status --hostname github.com
gh api user --jq .login
```

## Prepare a minor release

A minor release is `X.Y.0` with `Y` incremented and patch reset to `0`.

1. Create a release branch from the current `upstream/main`:

   ```shell
   git fetch upstream main
   git checkout -b release/vX.Y.0 upstream/main
   ```

2. Remove the `-dev` suffix from both version fields in `package.json`:

   - `version`
   - `consolePlugin.version`

3. Verify the build compiles:

   ```shell
   yarn build
   ```

4. Commit and push to your fork:

   ```shell
   git add package.json
   git commit -s -m "vX.Y.0"
   git push origin release/vX.Y.0
   ```

5. Open a PR targeting `main`:

   ```shell
   gh pr create --repo Kuadrant/kuadrant-console-plugin \
     --base main --title "vX.Y.0" --body "Release vX.Y.0"
   ```

6. Merge only after all required CI checks pass. The commit eventually tagged
   must be a reviewed PR merge at the tip of `main`.

## Prepare a patch release

A patch release is `X.Y.Z` where `Z > 0`.

1. Create a release branch from the current `upstream/release-X.Y`:

   ```shell
   git fetch upstream release-X.Y
   git checkout -b release/vX.Y.Z upstream/release-X.Y
   ```

2. Set both version fields in `package.json` to the patch version (e.g.,
   `0.5.0` → `0.5.1`).

3. Verify the build compiles:

   ```shell
   yarn build
   ```

4. Commit and push to your fork:

   ```shell
   git add package.json
   git commit -s -m "vX.Y.Z"
   git push origin release/vX.Y.Z
   ```

5. Open a PR targeting `release-X.Y`:

   ```shell
   gh pr create --repo Kuadrant/kuadrant-console-plugin \
     --base release-X.Y --title "vX.Y.Z" --body "Release vX.Y.Z"
   ```

6. Merge only after all required CI checks pass.

## Command-driven release

After the preparation PR is merged, check out the merge commit at the tip of
`main` (minor) or `release-X.Y` (patch) with a clean worktree, then run one of:

```text
/release minor
/release minor X.Y.0
/release patch
/release patch X.Y.Z
```

The version is normally derived from `package.json`. Supplying it makes the
version an additional assertion; the command never edits any file.

Before changing anything, the command checks the branch, upstream
synchronization, stable versions, release PR, required CI, tag/release absence
and Quay.io state, and chooses the release notes start tag and whether the
release becomes latest. It prints the one tag ref it will push and whether the
matching `release-X.Y` branch will be created or retained, then asks for
confirmation. It creates and verifies a signed tag, pushes only that tag,
ensures the upstream release branch exists, creates the GitHub Release with
generated notes, waits for the Quay.io image build (about 12 minutes), and
verifies the image tag, its platforms and that it never expires.

## Equivalent manual release

Run these commands from the repository root after the release PR has merged.
Set `RELEASE_TYPE` to `minor` or `patch` and omit the leading `v` from
`VERSION`.

```shell
REPO=Kuadrant/kuadrant-console-plugin
RELEASE_TYPE=minor
VERSION=X.Y.Z
TAG=v${VERSION}
case "$RELEASE_TYPE" in
  minor) BRANCH=main ;;
  patch) BRANCH=release-${VERSION%.*} ;;
  *) exit 1 ;;
esac
HEAD_SHA=$(git rev-parse HEAD)
```

### 1. Preflight

Require a clean, synchronized `$BRANCH` and human `gh` credentials:

```shell
test -z "$(git status --porcelain=v1)"
test "$(git branch --show-current)" = "$BRANCH"
test -z "${GH_TOKEN:-}"
test -z "${GITHUB_TOKEN:-}"

git remote get-url upstream
gh auth status --hostname github.com
gh api user --jq .login

git fetch --no-tags upstream \
  "refs/heads/${BRANCH}:refs/remotes/upstream/${BRANCH}"
test "$HEAD_SHA" = "$(git rev-parse "refs/remotes/upstream/${BRANCH}")"
```

Read and compare the two version fields:

```shell
TOP_VERSION=$(node -p "require('./package.json').version")
PLUGIN_VERSION=$(node -p "require('./package.json').consolePlugin.version")

test "$TOP_VERSION" = "$PLUGIN_VERSION"
test "$TOP_VERSION" = "$VERSION"
node -e 'process.exit(/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(process.argv[1]) ? 0 : 1)' \
  "$VERSION"
```

For a minor release, require the patch component to be zero. For a patch
release, require it to be greater than zero:

```shell
PATCH_VERSION=${VERSION##*.}
if test "$RELEASE_TYPE" = minor; then
  test "$PATCH_VERSION" -eq 0
elif test "$RELEASE_TYPE" = patch; then
  test "$PATCH_VERSION" -gt 0
else
  exit 1
fi
```

Require the tag and GitHub Release to be absent:

```shell
if git show-ref --verify --quiet "refs/tags/${TAG}"; then exit 1; fi
REMOTE_TAG_REFS=$(git ls-remote --tags upstream \
  "refs/tags/${TAG}" "refs/tags/${TAG}^{}") || exit 1
test -z "$REMOTE_TAG_REFS"

RELEASE_OUTPUT=$(gh release view "$TAG" --repo "$REPO" 2>&1)
RELEASE_STATUS=$?
if test "$RELEASE_STATUS" -eq 0 || \
   test "$RELEASE_OUTPUT" != "release not found"; then
  printf '%s\n' "$RELEASE_OUTPUT" >&2
  exit 1
fi
```

Find the PR associated with the exact commit. The output must contain exactly
one merged PR targeting `$BRANCH`, with `merge_commit_sha` equal to `HEAD_SHA`:

```shell
gh api "repos/${REPO}/commits/${HEAD_SHA}/pulls" \
  --jq '.[] | {number, base: .base.ref, merge_commit_sha, merged_at, url: .html_url}'
```

Set `PR` to that number and verify its state and every configured required
check. Also inspect all checks and require passing `build`, `lint`, `i18n`,
`unit`, and `e2e-smoke / e2e-rbac` jobs, even when a job is not required by the
ruleset. Pending, skipped, missing, cancelled, or failed checks in either set
block the release:

```shell
PR=<release-pr-number>
gh pr view "$PR" --repo "$REPO" \
  --json state,mergedAt,baseRefName,mergeCommit,url
gh pr checks "$PR" --repo "$REPO" --required
gh pr checks "$PR" --repo "$REPO"
```

Verify the image tag is absent from Quay.io:

```shell
QUAY_RESPONSE=$(curl -sf \
  "https://quay.io/api/v1/repository/kuadrant/console-plugin/tag/?specificTag=${TAG}")
QUAY_TAG_COUNT=$(printf '%s' "$QUAY_RESPONSE" | node -e '
  const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
  console.log((data.tags || []).length);
')
test "$QUAY_TAG_COUNT" -eq 0
```

Choose the release notes start tag: the highest stable tag below `VERSION` that
is an ancestor of `HEAD_SHA`. GitHub's automatic choice ignores streams; for a
`release-0.4` patch after v0.4.3 it picks v0.4.2.

```shell
PREVIOUS_TAG=$(git ls-remote --tags --refs upstream 'refs/tags/v*' |
  sed 's|.*refs/tags/||' |
  node -e '
    const parse = (v) => v.replace(/^v/, "").split(".").map(Number);
    const cmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);
    const target = parse(process.argv[1]);
    require("fs").readFileSync(0, "utf8").split("\n")
      .filter((t) => /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(t))
      .filter((t) => cmp(parse(t), target) < 0)
      .sort((a, b) => cmp(parse(b), parse(a)))
      .forEach((t) => console.log(t));
  ' "$VERSION" |
  while read -r CANDIDATE; do
    STATUS=$(gh api "repos/${REPO}/compare/${CANDIDATE}...${HEAD_SHA}" --jq .status) || exit 1
    if test "$STATUS" = ahead; then
      echo "$CANDIDATE"
      break
    fi
  done)
test -n "$PREVIOUS_TAG"
```

Mark the release latest only when it is newer than the current latest release,
so a patch to an older stream never replaces it:

```shell
LATEST_TAG=$(gh api "repos/${REPO}/releases/latest" --jq .tag_name)
node -e 'process.exit(/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(process.argv[1]) ? 0 : 1)' \
  "$LATEST_TAG"
if node -e '
  const [ours, latest] = process.argv.slice(1).map((v) => v.replace(/^v/, "").split(".").map(Number));
  process.exit(((ours[0] - latest[0]) || (ours[1] - latest[1]) || (ours[2] - latest[2])) > 0 ? 0 : 1);
' "$VERSION" "$LATEST_TAG"; then
  LATEST_FLAG=--latest
else
  LATEST_FLAG=--latest=false
fi
```

### 2. Sign and push the tag

Fetch and repeat the branch, version, PR/CI, remote-tag, release, Quay.io,
start-tag and latest-release checks immediately before tagging. Then create the
signed annotated tag:

```shell
git tag -s "$TAG" "$HEAD_SHA" -m "$TAG"
test "$(git cat-file -t "refs/tags/${TAG}")" = tag
git verify-tag "$TAG"
test "$(git rev-list -n 1 "$TAG")" = "$HEAD_SHA"
```

Push only the intended ref. Never use `--tags`, `--follow-tags`, or force:

```shell
git push upstream "refs/tags/${TAG}:refs/tags/${TAG}"
```

Verify the remote tag object and its peeled commit:

```shell
test "$(git ls-remote --tags upstream "refs/tags/${TAG}" | awk '{print $1}')" = \
  "$(git rev-parse "refs/tags/${TAG}")"
test "$(git ls-remote --tags upstream "refs/tags/${TAG}^{}" | awk '{print $1}')" = \
  "$HEAD_SHA"
```

### 3. Ensure the upstream release branch exists

Create the matching release branch at the verified tag commit only if absent.
An existing branch keeps its current head:

```shell
RELEASE_BRANCH=release-${VERSION%.*}
RELEASE_BRANCH_REF=$(git ls-remote --heads upstream \
  "refs/heads/${RELEASE_BRANCH}") || exit 1
if test -z "$RELEASE_BRANCH_REF"; then
  gh api --method POST "repos/${REPO}/git/refs" \
    -f "ref=refs/heads/${RELEASE_BRANCH}" \
    -f "sha=${HEAD_SHA}" || exit 1
  test "$(git ls-remote --heads upstream "refs/heads/${RELEASE_BRANCH}" | awk '{print $1}')" = \
    "$HEAD_SHA" || exit 1
fi
```

If creation fails, inspect the exact remote branch before resuming. The
create-only API request preserves any branch created concurrently.

### 4. Publish the GitHub Release

The existing remote tag is the source of truth. Do not pass `--target`:

```shell
test -z "${GH_TOKEN:-}"
test -z "${GITHUB_TOKEN:-}"
gh api user --jq .login
gh release create "$TAG" --repo "$REPO" --verify-tag --generate-notes \
  --notes-start-tag "$PREVIOUS_TAG" "$LATEST_FLAG"
gh release view "$TAG" --repo "$REPO" \
  --json tagName,isDraft,isPrerelease,publishedAt,url
```

### 5. Wait for the Quay.io image build

Allow up to two minutes for the tag-push event to appear. Repeat this query
until it returns exactly one run whose branch is `$TAG` and SHA is `$HEAD_SHA`:

```shell
gh run list --repo "$REPO" \
  --workflow build-push.yaml \
  --event push \
  --branch "$TAG" \
  --commit "$HEAD_SHA" \
  --json databaseId,headBranch,headSha,status,conclusion,url
```

Then wait for that exact run. The multi-arch build takes about 12 minutes:

```shell
RUN_ID=<databaseId>
gh run watch "$RUN_ID" --repo "$REPO" --compact --exit-status
```

After it succeeds, poll Quay.io for up to five minutes until the tag appears.
Require no expiry and a manifest list covering the platforms built by
`build-push.yaml`:

```shell
PLATFORMS=$(git show "${HEAD_SHA}:.github/workflows/build-push.yaml" |
  sed -n 's/^ *platforms: *//p')
DIGEST=$(curl -sf \
  "https://quay.io/api/v1/repository/kuadrant/console-plugin/tag/?specificTag=${TAG}" |
  node -e '
    const tag = (JSON.parse(require("fs").readFileSync(0, "utf8")).tags || [])
      .find((t) => t.name === process.argv[1]);
    if (!tag || tag.expiration) process.exit(1);
    console.log(tag.manifest_digest);
  ' "$TAG")
test -n "$DIGEST"
curl -sf "https://quay.io/api/v1/repository/kuadrant/console-plugin/manifest/${DIGEST}" |
  node -e '
    const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const found = (JSON.parse(data.manifest_data).manifests || [])
      .map((m) => `${m.platform.os}/${m.platform.architecture}`).sort().join(",");
    const expected = process.argv[1].split(",").sort().join(",");
    process.exit(data.is_manifest_list && found === expected ? 0 : 1);
  ' "$PLATFORMS"
```

Published tags: <https://quay.io/repository/kuadrant/console-plugin?tab=tags>.

## Recovery

Never move or force-push a remote tag. Inventory the tag, GitHub Release,
workflow run, and Quay.io image before choosing a recovery point.

### The tag already exists

Inspect it with `git ls-remote`. If the remote tag is absent locally, fetch only
that tag before inspecting:

```shell
git fetch --no-tags upstream \
  "refs/tags/${TAG}:refs/tags/${TAG}"
```

- If it exists only locally and was created by a failed release attempt, reuse
  it only when it is signed, annotated, and points to the synchronized selected
  branch tip. Otherwise, after confirming the exact tag name, remove only the local tag
  with `git tag -d $TAG` and rerun the full preflight.
- If the remote tag is correct but no GitHub Release exists, verify that the tag
  is signed and points to the synchronized selected branch tip, rerun the remaining
  read-only preflight checks while skipping the tag-absence gate, and resume
  with `gh release create --verify-tag`.
- If the remote tag points anywhere unexpected, stop. Do not delete or replace
  it; choose a new version or agree a recovery with the maintainers.

### GitHub Release creation failed

Use `gh release view $TAG` to determine whether publication actually happened. If
no release exists and the remote tag verifies correctly, retry release creation.
If the release exists, do not create another one; locate the matching push-event
run by tag and SHA.

### Quay.io image build failed

Check `gh run view $RUN_ID --log-failed` for the failure details. The user can
rerun the failed workflow manually via GitHub Actions. Do not automatically rerun
from the command. If the image already exists at the expected tag, do not rebuild
— verify and report it.

## Post-release image references

Stable images are pinned by tag. After each release, open a PR to `main`
updating the README version matrix and operator variable table, and the plugin
streams table in `docs/versioning.md`. Update the matching
`RELATED_IMAGE_CONSOLE_PLUGIN_*` value in the Kuadrant operator.

## Post-release development version

After the release and maintenance branch are verified, run `/bump-dev minor`
when `main` moves to the next minor, or `/bump-dev patch` when the next planned
release on `main` is a patch. This creates a PR to `main` with the `-dev` suffix
added to both version fields in `package.json`.

Choose the next version deliberately: `X.Y.(Z+1)-dev` is appropriate when the
next planned release is another patch; `X.(Y+1).0-dev` is appropriate when main
moves to the next minor. The release command does not make this commit and
nothing in this process pushes directly to `main`. After a patch from an older
stream, compare `upstream/main` with the target using semantic version precedence.
Preserve it if equal or later, including stable versions.
