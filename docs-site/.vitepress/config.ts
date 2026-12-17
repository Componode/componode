import { defineConfig, type HeadConfig } from "vitepress";
import { withMermaid } from "vitepress-plugin-mermaid";
import { formatDocsBuildIdentity } from "./docs-build";

// Dual-track publishing: production docs build with the default base; the
// development track (built from the main branch) sets DOCS_BASE and
// DOCS_DEV so it lives under /dev/ and carries a visible non-production
// banner. See docs/branching-and-releasing.md.
const docsBase = process.env.DOCS_BASE || "/componode/";
const isDev = process.env.DOCS_DEV === "1";
const docsBuildIdentity = formatDocsBuildIdentity({
  track: process.env.VITE_DOCS_TRACK,
  version: process.env.VITE_DOCS_VERSION,
  source: process.env.VITE_DOCS_SOURCE,
});

const devBannerHead: HeadConfig[] = isDev
  ? [
      [
        "style",
        {},
        ".dev-docs-banner{position:fixed;top:0;left:0;right:0;z-index:100;background:#b45309;color:#fff;text-align:center;padding:4px 8px;font-size:13px;font-weight:600}.VPNav{top:28px!important}body{padding-top:28px}",
      ],
      [
        "script",
        {},
        'document.addEventListener("DOMContentLoaded",function(){var b=document.createElement("div");b.className="dev-docs-banner";b.textContent="DEVELOPMENT DOCUMENTATION — built from main, not the production release";document.body.prepend(b)})',
      ],
    ]
  : [];

export default withMermaid(
  defineConfig({
  title: isDev ? "Componode (dev)" : "Componode",
  description:
    "Open-source, self-hosted Digital Product Asset Management — a personal learning project in AI-assisted development",
  srcDir: "../docs",
  srcExclude: ["**/.vitepress/**"],
  outDir: "./.vitepress/dist",
  vite: {
    ssr: {
      noExternal: ["vitepress-openapi"],
    },
  },
  cleanUrls: true,
  base: docsBase,
  head: devBannerHead,
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: "Guide", link: "/quickstart" },
      { text: "Importers", link: "/importers/" },
      { text: "Deploy & Operate", link: "/deployment" },
      { text: "Reference", link: "/openapi-reference" },
      { text: "Contribute", link: "/contributing" },
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Quickstart", link: "/quickstart" },
          { text: "Using the catalog", link: "/using-the-catalog" },
          { text: "Credentials & access", link: "/credentials-and-access" },
          { text: "Digital Products in depth", link: "/digital-products" },
        ],
      },
      {
        text: "Importers",
        items: [
          { text: "Overview", link: "/importers/" },
          { text: "GitHub", link: "/importers/github" },
          { text: "Alibaba Cloud", link: "/importers/alibaba-cloud" },
          { text: "Docker", link: "/importers/docker" },
          { text: "OpenShift", link: "/importers/openshift" },
          { text: "API URL", link: "/importers/api-url" },
          { text: "Web URL", link: "/importers/web-url" },
          { text: "AWS (scaffold)", link: "/importers/aws" },
          { text: "Azure (scaffold)", link: "/importers/azure" },
          { text: "Kubernetes (scaffold)", link: "/importers/kubernetes" },
          { text: "MCP Server (scaffold)", link: "/importers/mcp-server" },
          { text: "SBOM File", link: "/importers/sbom-file" },
        ],
      },
      {
        text: "Deploy & Operate",
        items: [
          { text: "Deployment", link: "/deployment" },
          { text: "Import Agents", link: "/import-agents" },
          { text: "Agent wire protocol", link: "/agent-protocol" },
          { text: "Security design", link: "/security" },
          {
            text: "Security review 2026-12-11",
            link: "/security_assessments/security-review-2026-12-11-237817a1",
          },
          { text: "Troubleshooting & FAQ", link: "/troubleshooting" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "Interactive API (OpenAPI)", link: "/openapi-reference" },
          { text: "API conventions & tables", link: "/api" },
          { text: "URL Checks", link: "/url-checks" },
          { text: "Vocabulary", link: "/vocabulary" },
        ],
      },
      {
        text: "Contributors",
        items: [
          { text: "Contributing", link: "/contributing" },
          { text: "Architecture overview", link: "/architecture" },
          { text: "Importer development", link: "/importer-development" },
          { text: "UX/UI reference", link: "/ux" },
          { text: "Branching & releasing", link: "/branching-and-releasing" },
          { text: "Release process", link: "/release" },
          { text: "Roadmap", link: "/roadmap" },
        ],
      },
    ],
    outline: { level: [2, 3], label: "On this page" },
    search: { provider: "local" },
    editLink: {
      pattern: "https://github.com/Componode/componode/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },
    socialLinks: [
      { icon: "github", link: "https://github.com/Componode/componode" },
    ],
    footer: {
      message:
        `${docsBuildIdentity} — Released under the Apache 2.0 License. A personal learning project in AI-assisted development — not a production-grade solution.`,
      copyright: "Copyright © present Componode contributors",
    },
  },
  }),
);
