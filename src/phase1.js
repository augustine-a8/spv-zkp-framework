const fs = require("fs");
const path = require("path");
const protobuf = require("protobufjs");
const { MerkleTree } = require("merkletreejs");
const circomlibjs = require("circomlibjs");
const { performance } = require("perf_hooks");

const { getSuitableBlocks } = require("./util");

const root = protobuf.loadSync(
  path.resolve(__dirname, "..", "protos/common/common.proto")
);
const Block = root.lookupType("common.Block");

async function generateSPVProof(batchSize) {
  let poseidon;
  try {
    poseidon = await circomlibjs.buildPoseidon();
    // console.log("Poseidon initialized successfully");
  } catch (error) {
    throw new Error(`Failed to initialize Poseidon: ${error.message}`);
  }

  function poseidonHash(data) {
    if (!poseidon) {
      throw new Error("Poseidon not initialized");
    }
    let inputs;
    if (Array.isArray(data)) {
      inputs = data.map(BigInt);
    } else {
      const hexString = Buffer.isBuffer(data) ? data.toString("hex") : data;
      inputs = [BigInt(`0x${hexString.replace(/^0x/, "")}`)];
    }
    const hash = poseidon(inputs);
    return poseidon.F.toString(hash);
  }

  function buildMerkleTreeFromTransactions(transactions) {
    if (!transactions || transactions.length === 0) {
      throw new Error(`No transactions found in block ${j}`);
    }
    if (transactions.length > 256) {
      throw new Error(
        `Too many transactions (${transactions.length}) in block ${j}. Circuit supports up to 256 with 8 levels.`
      );
    }
    const leaves = transactions.map((tx, index) => {
      if (!Buffer.isBuffer(tx)) {
        throw new Error(
          `Transaction at index ${index} in block ${j} is not a Buffer`
        );
      }
      const leaf = poseidonHash(tx);
      return leaf;
    });
    const tree = new MerkleTree(leaves, poseidonHash, {
      sort: false,
      duplicateOdd: true,
    });
    return tree;
  }

  const blocksDir = path.resolve(__dirname, "..", "blocks_folder");
  const suitableBlocks = getSuitableBlocks(blocksDir);

  let totalProofGenerationTime = 0; //ms
  let totalSPVProofSize = 0; //bytes
  const iterations = 50;

  for (let i = 0; i < iterations; ++i) {
    let proofGenerationTime = 0;

    const leavesBatch = [];
    const rootsBatch = [];
    const pathElementsBatch = [];
    const pathIndicesBatch = [];

    try {
      for (let j = 0; j < batchSize; j++) {
        const blockIndex = Math.floor(Math.random() * suitableBlocks.length);
        const block = suitableBlocks[blockIndex];

        const blockPath = block.blockPath;
        const blockName = blockPath.split("/").at(-1).split(".").at(0);

        const blockBytes = fs.readFileSync(block.blockPath);
        const blockMessage = Block.decode(blockBytes);
        const blockObject = Block.toObject(blockMessage, { defaults: true });

        const transactions = blockObject.data.data;

        const tree = buildMerkleTreeFromTransactions(transactions);

        const targetTransactionIndex = Math.floor(Math.random() * 75);

        const targetTransaction = transactions[targetTransactionIndex];

        const start = performance.now();

        const targetLeaf = poseidonHash(targetTransaction);
        // console.log(
        //   `${blockName} Target Leaf (transaction ${targetTransactionIndex}):`,
        //   targetLeaf
        // );
        const merkleProof = tree.getProof(targetLeaf, targetTransactionIndex);

        // Verify proof locally
        const isValid = tree.verify(merkleProof, targetLeaf, tree.getRoot());
        // console.log(
        //   `${blockName} Local Merkle Proof Verification for transaction ${targetTransactionIndex}:`,
        //   isValid ? "Valid" : "Invalid"
        // );
        if (!isValid) {
          throw new Error(
            `Invalid Merkle proof for transaction ${targetTransactionIndex} in ${blockName}`
          );
        }

        // Compute root circuit-style to match VerifyMultiMerklePath.circom
        let computedPath = [targetLeaf];
        for (let i = 0; i < merkleProof.length; i++) {
          const sibling = poseidon.F.toString(merkleProof[i].data);
          const s = merkleProof[i].position === "left" ? 0 : 1; // Circuit: left=0, right=1
          const inputs =
            s === 1 ? [sibling, computedPath[i]] : [computedPath[i], sibling];
          computedPath[i + 1] = poseidonHash(inputs);
        }
        const circuitComputedRoot = computedPath[merkleProof.length];
        // console.log(`${blockName} Circuit Computed Root:`, circuitComputedRoot);

        const pathElements = merkleProof.map((p) =>
          poseidon.F.toString(p.data)
        );
        const pathIndices = merkleProof.map((p) =>
          p.position === "left" ? 0 : 1
        );

        const end = performance.now();
        proofGenerationTime += end - start;

        leavesBatch.push(targetLeaf);
        rootsBatch.push(circuitComputedRoot); // Use circuit-computed root
        pathElementsBatch.push(pathElements);
        pathIndicesBatch.push(pathIndices);
      }

      const input = {
        leaves: leavesBatch,
        roots: rootsBatch,
        pathElements: pathElementsBatch,
        pathIndices: pathIndicesBatch,
      };

      if (!fs.existsSync("spv_proof")) {
        fs.mkdirSync("spv_proof");
      }
      const spvProofPath = `spv_proof/spv_proof_${batchSize}.json`;
      fs.writeFileSync(spvProofPath, JSON.stringify(input, null, 2));
      // console.log(
      //   `SPV proof generated for ${batchSize} ${
      //     batchSize > 1 ? "transactions" : "transaction"
      //   }`
      // );
      totalSPVProofSize += fs.statSync(spvProofPath).size;
    } catch (error) {
      console.error("Error in Phase 1:", error.message);
      throw error;
    }
    totalProofGenerationTime += proofGenerationTime;
  }

  const averageProofGenerationTime = totalProofGenerationTime / iterations;

  const averageSPVProofSize = totalSPVProofSize / iterations;
  return {
    averageProofGenerationTime: averageProofGenerationTime.toFixed(2),
    averageSPVProofSize,
  };
}

const main = async () => {
  const batchSizes = [1, 4, 8, 16, 32];
  const spvProofGenerationTimes = {};
  const spvProofSizes = {};

  const promises = batchSizes.map((batchSize) => {
    return generateSPVProof(parseInt(batchSize)).then((results) => {
      console.log("Batch Size: ", batchSize);

      const { averageProofGenerationTime, averageSPVProofSize } = results;

      console.log(
        `Average SPV proof generation time: ${averageProofGenerationTime} ms`
      );
      console.log(`Average SPV proof size in bytes: ${averageSPVProofSize}`);
      console.log();

      spvProofGenerationTimes[batchSize] = averageProofGenerationTime;
      spvProofSizes[batchSize] = averageSPVProofSize;
    });
  });

  try {
    await Promise.all(promises);

    fs.writeFileSync(
      "metrics/spv_proof_generation_times.json",
      JSON.stringify(spvProofGenerationTimes, null, 2)
    );
    fs.writeFileSync(
      "metrics/spv_proof_sizes.json",
      JSON.stringify(spvProofSizes, null, 2)
    );

    console.log("Metrics successfully written to files.");
  } catch (error) {
    console.error("Main error:", error.message);
    console.error(error.stack);
    process.exit(1);
  }
};

main();
