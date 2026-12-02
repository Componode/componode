#!/usr/bin/env node

const requirements = [];
for (let index = 2; index < process.argv.length; index += 1) {
  const argument = process.argv[index];
  if (argument !== "--requirement") {
    console.error(`::error::Unexpected argument '${argument}'. Use --requirement <job>=<result>.`);
    process.exit(2);
  }
  const pair = process.argv[index + 1];
  index += 1;
  if (!pair || !pair.includes("=")) {
    console.error("::error::Each --requirement value must be shaped as <job>=<result>.");
    process.exit(2);
  }
  const separator = pair.indexOf("=");
  requirements.push({
    job: pair.slice(0, separator),
    result: pair.slice(separator + 1),
  });
}

if (requirements.length === 0) {
  console.error("::error::At least one --requirement <job>=<result> pair is required.");
  process.exit(2);
}

const failures = [];
for (const { job, result } of requirements) {
  if (!job) {
    failures.push("a dependency result was provided with an empty job name");
  } else if (result !== "success") {
    failures.push(`required check dependency '${job}' result is '${result || "missing"}', not success`);
  }
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`::error::${message}`);
  }
  process.exit(1);
}

console.log(`All ${requirements.length} required check dependencies succeeded.`);
