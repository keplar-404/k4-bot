// Run: cd packages/shared && bun --env-file=../../apps/ai-agent/.env scripts/computer-template.ts
import { defaultBuildLogger, Template } from "e2b";
import { COMPUTER_TEMPLATE } from "../src/computer";

// Ubuntu's chromium is a snap stub (no snapd), so use Google Chrome's .deb.
const template = Template({ fileContextPath: import.meta.dir })
	.fromTemplate("desktop")
	.runCmd(
		[
			"apt-get update",
			"wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb",
			"DEBIAN_FRONTEND=noninteractive apt-get install -y /tmp/chrome.deb gimp ristretto file-roller fonts-noto-core fonts-noto-color-emoji ffmpeg poppler-utils",
			"rm -f /tmp/chrome.deb",
			"apt-get clean && rm -rf /var/lib/apt/lists/*",
		],
		{ user: "root" },
	)
	// browser-use is pinned because it moves fast; cua-driver installs latest.
	.runCmd(
		[
			"curl -fsSL https://cua.ai/driver/install.sh | bash",
			"curl -LsSf https://astral.sh/uv/install.sh | sh",
			"~/.local/bin/uv tool install 'browser-use==1.0.6'",
			"~/.local/bin/cua-driver --version && ~/.local/bin/browser-use --version",
		],
		{ user: "user" },
	)
	.copy("k4-agent.sh", "/usr/local/bin/k4-agent", { user: "root", mode: 0o755 })
	.runCmd(
		[
			"install -m 755 /home/user/.local/bin/cua-driver /usr/local/bin/cua-driver",
			"mkdir -p /opt/uv && UV_TOOL_DIR=/opt/uv/tools UV_TOOL_BIN_DIR=/usr/local/bin UV_PYTHON_INSTALL_DIR=/opt/uv/python /home/user/.local/bin/uv tool install 'browser-use==1.0.6'",
			// apt's yt-dlp is too old for today's sites.
			"UV_TOOL_DIR=/opt/uv/tools UV_TOOL_BIN_DIR=/usr/local/bin UV_PYTHON_INSTALL_DIR=/opt/uv/python /home/user/.local/bin/uv tool install yt-dlp",
			"groupadd -f k4 && usermod -aG k4 user && install -d -m 2775 -g k4 /home/shared && ln -sfn /home/shared /home/user/Shared",
			"/usr/local/bin/browser-use --version && /usr/local/bin/cua-driver --version && yt-dlp --version && ffmpeg -version && pdftotext -v",
		],
		{ user: "root" },
	)
	// iptables is used at runtime to close every port except the stream and E2B's envd.
	.runCmd(
		[
			"apt-get update",
			"DEBIAN_FRONTEND=noninteractive apt-get install -y iptables python3-jwcrypto",
			"apt-get clean && rm -rf /var/lib/apt/lists/*",
			"python3 -c 'import jwcrypto' && iptables --version",
		],
		{ user: "root" },
	);

await Template.build(template, COMPUTER_TEMPLATE, {
	cpuCount: 4,
	memoryMB: 8192,
	onBuildLogs: defaultBuildLogger(),
});
console.log(`template ${COMPUTER_TEMPLATE} ready`);
