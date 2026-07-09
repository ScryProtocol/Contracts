// hardhat-chai-matchers replaces the old hardhat-waffle plugin: same
// revertedWith/emit matcher API without ethereum-waffle's ganache-core
// dependency tree (dozens of critical-severity advisories, all dev-time).
require("@nomiclabs/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

/**
 * Self-contained Hardhat config for the x402s state-channel package.
 *
 * Without this, `npx hardhat compile` resolves to the parent repo's config
 * and never builds x402s/contracts into x402s/artifacts, which the deep
 * integration tests (test/helpers/local-chain.js) load directly.
 *
 * @type import('hardhat/config').HardhatUserConfig
 */
module.exports = {
  defaultNetwork: "hardhat",
  solidity: {
    compilers: [
      {
        version: "0.8.28",
        settings: {
          evmVersion: "cancun",
          optimizer: { enabled: true, runs: 200 }
        }
      }
    ]
  },
  networks: {
    hardhat: {},
    sepolia: {
      url: process.env.RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : []
    },
    base: {
      url: process.env.RPC_URL || "https://mainnet.base.org",
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : []
    }
  }
};
