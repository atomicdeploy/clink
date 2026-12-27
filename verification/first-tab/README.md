# First Tab after pasting a command

[Full terminal results](results.tsv) · [Build workflow](https://github.com/atomicdeploy/clink/blob/b2ac57a3f5422854c2c022270ab92870b5f11aec/.github/workflows/compare-first-tab.yml) · [Related clink-completions PR](https://github.com/vladimir-kotikov/clink-completions/pull/224#issuecomment-8122425243)

## Minimal reproduction

1. Put the following line in `completions\whoami.lua` under a clean Clink script directory.

   ```lua
   clink.argmatcher("whoami"):addarg({"zzprobe"})
   ```

2. Use a fresh profile with `autosuggest.enable = true`, `autosuggest.async = true` and `autosuggest.strategy = completion`. Bind Tab to `complete` in the profile's `.inputrc` with `"\C-i": complete`.
3. Start CMD with Clink in a directory containing a file named `zzp-file.txt`. Paste `whoami zzp` in one input event at the first prompt. Wait half a second and press Tab once. Leave the line unexecuted.

The original build inserted `zzp-file.txt` in five fresh processes. The patched build inserted `zzprobe` in all five. Recognition runs asynchronously, so the outcome can depend on timing. With the file absent, the original build left the line unchanged. Both builds completed the filename when I removed the matcher.

## Source and binaries

| | Before | After |
|---|---|---|
| Source | [853821d](https://github.com/chrisant996/clink/commit/853821dd71afe3879cccb2e503be546170d90637) | [b9253ff](https://github.com/atomicdeploy/clink/commit/b9253fff669f9a1563c31c83f71c46c332114e17) |
| Clink version in the process log | `1.9.38.853821.853821d` | `1.9.38.b9253f.b9253ff` |
| Local test suite | 106 passed, 0 failed | 106 passed, 0 failed |
| Interactive checks | 8/18 passed | 18/18 passed |

I ran the x64 Final binaries from [this build](https://github.com/atomicdeploy/clink/actions/runs/52164443298) on Windows 11 (build 26200) under ConPTY. The workflow checked out the two commits separately, built both Lua compilers, regenerated the embedded scripts and ran `bld.cmd /fin /x64`. I checked the artifact digests, individual file checksums and the loaded DLL path and version in every fresh profile.

Both jobs initially failed the same test at [abbrev.cpp line 208](https://github.com/chrisant996/clink/blob/853821dd71afe3879cccb2e503be546170d90637/clink/lib/test/abbrev.cpp#L194-L209). The expected path contained `RUNNER~1` while the expanded path contained `runneradmin`. Both downloaded test executables passed locally with a full temp path. [The repeat build](https://github.com/atomicdeploy/clink/actions/runs/52164868803) uses the runner's full temp path for the same test suite.

## Repeat the automated checks

The [test harness](run.cjs) uses Windows, Node.js, `node-pty` and `@xterm/headless`. I used Node 26.14.0, node-pty 1.1.0-beta35 and @xterm/headless 5.6.0-beta.136. Put the two extracted artifacts in `before` and `after` below a working directory. Each contains the x64 loader, DLL and a `revision.txt` file with the full source commit. From that directory run the following, adjusting the path to the harness as needed.

```bat
node run.cjs . minimal first-run
```

Each row uses a new CMD process, a unique profile and a fresh working directory. The harness writes the input in one call except for the split-input controls. It sends a real Tab, reads the terminal text up to the cursor to exclude suggestions, then clears the input. The five paste cases use no startup Lua scripts. For additional runs, choose a new batch name.

For the three optional command checks, point `TEST_COMPLETIONS` at [the tested revision of clink-completions](https://github.com/atomicdeploy/clink-completions/tree/8b48aec446823b9c3ba4952ce993ac563053ec6b) and put the commands on PATH.

```bat
node run.cjs . cli commands
```

I used Arduino CLI 1.6.1, GitHub CLI 2.108.0 and rclone 1.76.1. The harness creates a temporary local rclone backend and a separate GitHub CLI configuration directory. These checks also compare the displayed command with Readline's edit buffer after Tab. They do not execute the completed input.
