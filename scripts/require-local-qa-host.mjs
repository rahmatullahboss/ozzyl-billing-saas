const blocked = ["CI", "CODESPACES", "GITHUB_ACTIONS"].filter((key) => Boolean(process.env[key]));
if (blocked.length) {
  console.error(`LOCAL_ONLY_QA_HOST_REQUIRED: refusing QA on ${blocked.join(",")}`);
  process.exit(2);
}
