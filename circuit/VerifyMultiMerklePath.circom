pragma circom 2.0.0;

include "../node_modules/circomlib/circuits/poseidon.circom";

template DualMux() {
    signal input in[2];
    signal input s;
    signal output out[2];

    s * (s - 1) === 0;
    out[0] <== (in[1] - in[0]) * s + in[0]; // left = in[1] (pathElements) if s=1, in[0] (computedPath) if s=0
    out[1] <== (in[0] - in[1]) * s + in[1]; // right = in[0] (computedPath) if s=1, in[1] (pathElements) if s=0
}

template VerifyMerklePath(levels) {
    signal input leaf;
    signal input pathElements[levels];
    signal input pathIndices[levels];
    signal output out; // Explicit output for computed root

    component mux[levels];
    component hashers[levels];

    signal computedPath[levels + 1];
    computedPath[0] <== leaf;
    log("Leaf:", leaf);

    for (var i = 0; i < levels; i++) {
        log("Level", i, ":");
        log("  pathElements[", i, "]:", pathElements[i]);
        log("  pathIndices[", i, "]:", pathIndices[i]);
        log("  computedPath[", i, "]:", computedPath[i]);

        mux[i] = DualMux();
        mux[i].in[0] <== computedPath[i];
        mux[i].in[1] <== pathElements[i];
        mux[i].s <== pathIndices[i];

        log("  selector.out[0] (left):", mux[i].out[0]);
        log("  selector.out[1] (right):", mux[i].out[1]);

        hashers[i] = Poseidon(2);
        hashers[i].inputs[0] <== mux[i].out[0];
        hashers[i].inputs[1] <== mux[i].out[1];

        computedPath[i + 1] <== hashers[i].out;

        log("  computedPath[", i + 1, "]:", computedPath[i + 1]);
    }

    out <== computedPath[levels];
}

template VerifyMultiMerklePath(levels, batchSize) {
    signal input leaves[batchSize];
    signal input roots[batchSize]; // Each leaf has its own root
    signal input pathElements[batchSize][levels];
    signal input pathIndices[batchSize][levels];

    component verifiers[batchSize];

    for (var j = 0; j < batchSize; j++) {
        log("Batch Item", j, ":");
        log("  Expected Root:", roots[j]);
        verifiers[j] = VerifyMerklePath(levels);
        verifiers[j].leaf <== leaves[j];
        for (var i = 0; i < levels; i++) {
            verifiers[j].pathElements[i] <== pathElements[j][i];
            verifiers[j].pathIndices[i] <== pathIndices[j][i];
        }
        roots[j] === verifiers[j].out; // Connect to output signal
        log("  Computed Root:", verifiers[j].out);
    }
}

component main {public [roots]} = VerifyMultiMerklePath(8, 32);