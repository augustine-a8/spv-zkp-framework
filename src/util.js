const path = require("path");
const fs = require("fs");
const protobuf = require("protobufjs");

const root = protobuf.loadSync(
  path.resolve(__dirname, "..", "protos/common/common.proto")
);
const Block = root.lookupType("common.Block");

const getSuitableBlocks = (blocksDir) => {
  const suitableBlocks = [];

  fs.readdirSync(blocksDir).forEach((file) => {
    const blockPath = path.join(blocksDir, file);

    const blockBytes = fs.readFileSync(blockPath);
    const blockMessage = Block.decode(blockBytes);
    const blockObject = Block.toObject(blockMessage, { defaults: true });

    const txs = blockObject.data.data;
    const txCount = txs.length;
    if (txCount > 127) {
      suitableBlocks.push({ blockPath, txCount });
    }
  });

  return suitableBlocks;
};

module.exports = {
  getSuitableBlocks,
};

// const blocksDir = path.resolve(__dirname, "..", "blocks_folder");
// const suitableBlocks = getSuitableBlocks(blocksDir);

// console.log(suitableBlocks);
