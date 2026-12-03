export interface DocsBuildMetadata {
  track?: string;
  version?: string;
  source?: string;
}

const LOCAL_BUILD_IDENTITY = "Local documentation build";

function clean(value: string | undefined): string {
  return value?.trim() ?? "";
}

export function formatDocsBuildIdentity(metadata: DocsBuildMetadata): string {
  const track = clean(metadata.track);
  const version = clean(metadata.version);
  const source = clean(metadata.source);

  if (!version || !source) return LOCAL_BUILD_IDENTITY;
  if (track === "production") {
    if (!/^\d+\.\d+\.\d+$/.test(version) || source !== `v${version}`) {
      throw new Error("Invalid production documentation build identity metadata");
    }
    return `Production documentation • Componode v${version} • source ${source}`;
  }
  if (track === "development") {
    if (!/^\d+\.\d+\.\d+$/.test(version) || !/^main@[0-9a-f]{12}$/.test(source)) {
      throw new Error("Invalid development documentation build identity metadata");
    }
    return `Development documentation • declared app v${version} • source ${source}`;
  }
  return LOCAL_BUILD_IDENTITY;
}
