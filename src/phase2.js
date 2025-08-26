const { execSync } = require("child_process");
const fs = require("fs");
const { performance } = require("perf_hooks");

async function generateZKP(batchSize) {
  let totalZKPGenerationTime = 0;
  let totalZKPSize = 0;
  const iterations = 50;

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    try {
      // console.log("Compiling VerifyMultiMerklePath.circom...");
      if (!fs.existsSync("circuit_artifacts")) {
        fs.mkdirSync("circuit_artifacts");
      }
      try {
        execSync(
          "circom circuit/VerifyMultiMerklePath.circom --r1cs --wasm --sym --output circuit_artifacts"
        );
        // console.log("Circuit compiled successfully");
      } catch (error) {
        throw new Error(`Circuit compilation failed: ${error.message}`);
      }

      // console.log("Running circuit-specific setup...");
      try {
        execSync(
          "snarkjs groth16 setup circuit_artifacts/VerifyMultiMerklePath.r1cs pot_file/pot18_final.ptau circuit_artifacts/VerifyMultiMerklePath_0000.zkey"
        );
        execSync(
          'snarkjs zkey contribute circuit_artifacts/VerifyMultiMerklePath_0000.zkey circuit_artifacts/VerifyMultiMerklePath_final.zkey --name="Contributor" -v -e="another random entropy"'
        );
        execSync(
          "snarkjs zkey export verificationkey circuit_artifacts/VerifyMultiMerklePath_final.zkey circuit_artifacts/verification_key.json"
        );
        // console.log(
        //   "Circuit-specific setup completed. VerifyMultiMerklePath_final.zkey generated"
        // );
      } catch (error) {
        throw new Error(`Circuit-specific setup failed: ${error.message}`);
      }

      // console.log("Generating witness...");
      try {
        execSync(
          `node circuit_artifacts/VerifyMultiMerklePath_js/generate_witness.js circuit_artifacts/VerifyMultiMerklePath_js/VerifyMultiMerklePath.wasm spv_proof/spv_proof_${batchSize}.json circuit_artifacts/witness.wtns`
        );
        // console.log("Witness generated successfully");
      } catch (error) {
        throw new Error(`Witness generation failed: ${error.message}`);
      }

      // console.log("Generating proof...");
      if (!fs.existsSync("zkp")) {
        fs.mkdirSync("zkp");
      }
      try {
        execSync(
          "snarkjs groth16 prove circuit_artifacts/VerifyMultiMerklePath_final.zkey circuit_artifacts/witness.wtns zkp/proof.json zkp/public.json"
        );
        // console.log("Proof generated successfully");
      } catch (error) {
        throw new Error(`Proof generation failed: ${error.message}`);
      }

      const end = performance.now();
      const ZKPGenerationTime = end - start;

      totalZKPGenerationTime += ZKPGenerationTime;

      totalZKPSize += fs.statSync("zkp/proof.json").size;

      // console.log("Verifying proof off-chain...");
      // try {
      //   const result = execSync(
      //     "snarkjs groth16 verify circuit_artifacts/verification_key.json zkp/public.json zkp/proof.json",
      //     { encoding: "utf8" }
      //   );
      //   console.log("Verification result:", result);
      //   if (result.includes("OK")) {
      //     console.log("Proof is valid!");
      //   } else {
      //     console.log("Proof is invalid.");
      //   }
      // } catch (error) {
      //   throw new Error(`Proof verification failed: ${error.message}`);
      // }
    } catch (error) {
      console.error("Error in Phase 3:", error.message);
      process.exit(1);
    }
  }

  const averageZKPGenerationTime = totalZKPGenerationTime / iterations;

  const averageZKPSize = totalZKPSize / iterations;

  return { averageZKPGenerationTime, averageZKPSize };
}

if (process.argv.length !== 3) {
  console.error("Usage: npm run phase2 <batchSize>");
  process.exit(1);
}

const batchSize = process.argv.at(-1);
generateZKP(parseInt(batchSize)).then(
  ({ averageZKPGenerationTime, averageZKPSize }) => {
    console.log(`Average ZKP generation time: ${averageZKPGenerationTime} ms`);
    console.log(`Average ZKP size in bytes: ${averageZKPSize}`);
    const obj = {
      averageZKPGenerationTime,
      averageZKPSize,
    };
    fs.writeFileSync(
      `metrics/zkp_metrics_${batchSize}.json`,
      JSON.stringify(obj, null, 2)
    );
  }
);

// const main = async () => {
//   const batchSizes = [1, 4, 8, 16, 32];

//   const zkpGenerationTimes = {};
//   const zkpSizes = {};

//   const promises = batchSizes.map(async (batchSize) => {
//     return generateZKP(batchSize).then((results) => {
//       const { averageZKPGenerationTime, averageZKPSize } = results;

//       console.log(
//         `Average ZKP generation time: ${averageZKPGenerationTime} ms`
//       );
//       console.log(`Average ZKP size in bytes: ${averageZKPSize}`);
//       console.log();

//       zkpGenerationTimes[batchSize] = averageZKPGenerationTime;
//       zkpSizes[batchSize] = averageZKPSize;
//     });
//   });

//   try {
//     await Promise.all(promises);

//     fs.writeFileSync(
//       "metrics/zkp_generation_times.json",
//       JSON.stringify(zkpGenerationTimes, null, 2)
//     );
//     fs.writeFileSync(
//       "metrics/zkp_sizes.json",
//       JSON.stringify(zkpSizes, null, 2)
//     );

//     console.log("Metrics successfully written to files.");
//   } catch (error) {
//     console.error("Main error:", error.message);
//     console.error(error.stack);
//     process.exit(1);
//   }
// };

// main();
