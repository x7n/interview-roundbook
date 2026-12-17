module.exports = {
  packagerConfig: {
    name: "Interview Roundbook Fixture Pilot",
    executableName: "RoundbookFixture",
    ignore: [/^\/(?!desktop(?:\/|$)|server(?:\/|$)|shared(?:\/|$)|catalog(?:\/|$)|dist(?:\/|$)|node_modules(?:\/|$)|package\.json$)/],
  },
  makers: [{ name: "@electron-forge/maker-dmg", config: {} }],
};
