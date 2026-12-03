import DefaultTheme from "vitepress/theme";
import Layout from "./Layout.vue";
import type { Theme } from "vitepress";
import { theme } from "vitepress-openapi/client";
import "vitepress-openapi/dist/style.css";
import "./custom.css";

export default {
  extends: DefaultTheme,
  Layout,
  async enhanceApp({ app }) {
    theme.enhanceApp({ app });
  },
} satisfies Theme;
