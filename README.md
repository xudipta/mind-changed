# MindChanged

See what Claude did in your session, on one page you can open on your phone.

You use Claude as usual. When you want to know how it got there, say **"show me the map"**. The page shows what Claude did, which ideas it dropped, where it changed its mind, and which claims have no action behind them.

This is an early version. It has not been tried in a session started from a phone yet.

## Install

In Claude Code on your computer:

```
/plugin install mindchanged --marketplace xudipta/mind-changed
```

For cloud sessions and the Claude mobile app, add the plugin to your Claude account at [claude.ai/customize/plugins](https://claude.ai/customize/plugins), then start a new session. A copy installed on your computer does not carry over.

Start a new session after installing, so the recorder sees it from the beginning.

## How it works

1. A small recorder notes each action while Claude works. It needs Node. Without Node, the map still works but is marked as written from memory.
2. When you ask, Claude writes the stops for the map and links each one to the record.
3. A script checks those links and draws the page. The script, not Claude, puts a warning on a claim that has no matching action or whose action failed.
4. Claude puts the page at a private link on claude.ai. If it cannot, you get a file to open in your browser. Private links need a paid Claude plan.

## What it cannot tell you

- **Why Claude really decided something.** Reasons on the map are Claude's own words.
- **Whether a matching action truly proves a claim.** Claude picks the match, and the script only checks that the action exists and ran. The page lists the actions so you can judge.
- **Every claim.** Claude chooses which claims to list, so it can miss one.

## Your data

The recorder keeps a log on the machine that runs the session, for 30 days after its last use. It holds the start of each message you send, plus the name, target and result of each action, such as a command or a file name. It does not hold file contents or what commands printed, apart from the start of an error message.

Common kinds of passwords and keys are hidden, but unusual ones can slip through. Read the page before you share it.

## Work on it

There is nothing to install. Run the tests with `node --test`, and try the plugin with `claude --plugin-dir .`

## Earlier project

This repository used to hold edge-mcp, an MCP server for Kubernetes clusters at the edge. It is no longer developed here. Its full code is kept in the history: [browse the last version](../../tree/af591a8bfc4099e87ac0069db1025691a3da410a).

## License

[Apache 2.0](LICENSE)
