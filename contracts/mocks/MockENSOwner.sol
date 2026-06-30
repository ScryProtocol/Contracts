// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract MockENSOwner {
    address private immutable owner;

    constructor(address initialOwner) {
        owner = initialOwner;
    }

    function ownerOf(uint256) external view returns (address) {
        return owner;
    }
}
