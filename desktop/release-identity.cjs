function releaseIdentity(metadata) {
  const commit = metadata.roundbookSource?.commit;
  return commit ? `${metadata.version}+${commit}` : metadata.version;
}
module.exports = { releaseIdentity };
