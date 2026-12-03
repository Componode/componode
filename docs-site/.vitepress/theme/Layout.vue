<script setup lang="ts">
import DefaultTheme from "vitepress/theme";
import { formatDocsBuildIdentity } from "../docs-build";

const { Layout } = DefaultTheme;
const docsBuildIdentity = formatDocsBuildIdentity({
  track: import.meta.env.VITE_DOCS_TRACK,
  version: import.meta.env.VITE_DOCS_VERSION,
  source: import.meta.env.VITE_DOCS_SOURCE,
});
</script>

<template>
  <Layout>
    <template #doc-footer-before>
      <p class="docs-build-identity">{{ docsBuildIdentity }}</p>
    </template>
  </Layout>
</template>
