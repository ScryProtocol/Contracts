// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IReentrantChannel {
    function deposit(bytes32 channelId, uint256 amount) external payable;
}

interface IReentrantTokenCtl {
    function approve(address, uint256) external returns (bool);
    function setHook(bool) external;
}

// A channel participant that, via the token's sender hook, reenters deposit()
// exactly once. Against an unguarded contract this over-credits totalBalance
// (measured-delta double count); against the nonReentrant guard the reentrant
// deposit reverts, failing the whole outer transferFrom.
contract ReentrantDepositor {
    address public channel;
    address public token;
    bytes32 public chanId;
    uint256 public constant INNER = 500 ether;
    bool private armed;

    constructor(address _channel, address _token) {
        channel = _channel;
        token = _token;
    }

    function setChan(bytes32 _id) external { chanId = _id; }

    function arm() external {
        armed = true;
        IReentrantTokenCtl(token).setHook(true);
    }

    function approve(uint256 amt) external {
        IReentrantTokenCtl(token).approve(channel, amt);
    }

    function doDeposit(uint256 outer) external {
        IReentrantChannel(channel).deposit(chanId, outer);
    }

    // Token sender hook — reenter deposit exactly once.
    function onSend(address, uint256) external {
        if (armed) {
            armed = false;
            IReentrantChannel(channel).deposit(chanId, INNER);
        }
    }
}
