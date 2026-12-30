// The plugins every README lists under "Other plugins", alphabetical by name. Archived plugins are not listed.
// `page` is the official plugin page; leave it out until the plugin is listed, and the row links the repo instead.
// `icon` is the icon's path in the repo (read from its main branch). After a change: release the kit, then refresh each
// plugin (docs/plugin-guide.md, "Other plugins").
export const PLUGINS = [
  { name: "Attach Secrets", package: "paseo-attach-secrets", repo: "tomgrin10/paseo-attach-secrets", page: "https://paseo.sh/plugins/tomgrin10/attach-secrets", icon: "assets/icon.png", line: "Give an agent a key or password without pasting it into the chat." },
  { name: "Changed my mind", package: "paseo-edit-messages", repo: "tomgrin10/paseo-edit-messages", page: "https://paseo.sh/plugins/tomgrin10/edit-messages", icon: "assets/icon.png", line: "Edit and delete messages you already sent; the agent gets a short correction." },
  { name: "Defer", package: "paseo-defer", repo: "tomgrin10/paseo-defer", page: "https://paseo.sh/plugins/tomgrin10/defer", icon: "assets/icon.png", line: "Send a message to an agent later: after a delay, at a set time, or when your usage resets." },
  { name: "Dictation", package: "paseo-dictation", repo: "tomgrin10/paseo-dictation", page: "https://paseo.sh/plugins/tomgrin10/dictation", icon: "assets/icon.png", line: "Dictate with a local model, and never lose a recording." },
  { name: "Follow-up", package: "paseo-follow-up", repo: "tomgrin10/paseo-follow-up", page: "https://paseo.sh/plugins/tomgrin10/follow-up", icon: "assets/icon.png", line: "Every agent, one inbox: what all your agents need from you, ranked." },
  { name: "Navigator", package: "paseo-switcher", repo: "tomgrin10/paseo-switcher", page: "https://paseo.sh/plugins/tomgrin10/switcher", icon: "assets/icon.png", line: "Back and forward through the workspaces, sessions and pages you visited." },
  { name: "Paseo by voice", package: "paseo-by-voice", repo: "tomgrin10/paseo-by-voice", page: "https://paseo.sh/plugins/tomgrin10/voice", icon: "assets/icon.png", line: "Talk with one of your agents in the ChatGPT or Claude app, when your hands are busy." },
  { name: "Paseo for Slack", package: "paseo-slack", repo: "tomgrin10/paseo-slack", page: "https://paseo.sh/plugins/tomgrin10/slack", icon: "assets/icon.png", line: "Write to your agents from Slack, and get their answers in the thread." },
  { name: "Send to Paseo", package: "send-to-paseo", repo: "tomgrin10/send-to-paseo", page: "https://paseo.sh/plugins/tomgrin10/send-to-paseo", icon: "plugin/assets/icon.png", line: "Start an agent on the GitHub or Graphite pull request you're looking at." },
  { name: "Smart Session", package: "paseo-smart-session", repo: "tomgrin10/paseo-smart-session", page: "https://paseo.sh/plugins/tomgrin10/smart-session", icon: "assets/icon.png", line: "See when your plan runs out, and let agents compact themselves at a safe point." },
  { name: "Transcript Search", package: "paseo-transcript-search", repo: "tomgrin10/paseo-transcript-search", page: "https://paseo.sh/plugins/tomgrin10/transcript-search", icon: "assets/icon.png", line: "Find what was said in any past session, on every connected host." },
  { name: "Transfer", package: "paseo-transfer", repo: "tomgrin10/paseo-transfer", page: "https://paseo.sh/plugins/tomgrin10/transfer", icon: "assets/icon.png", line: "Copy or move a workspace to another host, with its history and conversations." },
  { name: "Vitals", package: "paseo-vitals", repo: "tomgrin10/paseo-vitals", page: "https://paseo.sh/plugins/tomgrin10/vitals", icon: "assets/icon.png", line: "CPU, RAM and disk meters, and how much memory each agent uses." },
];
