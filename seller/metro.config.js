// The shared API client lives next to this app (platform/sdk), linked as @commerce/sdk.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "../sdk")];
module.exports = config;
