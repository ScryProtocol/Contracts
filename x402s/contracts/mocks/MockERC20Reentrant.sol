// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// ERC-777-style token: transferFrom invokes a "tokensToSend" hook on the sender
// BEFORE moving funds, opening a reentrancy window. Otherwise a plain ERC20.
// Used to prove the state channel's nonReentrant guard blocks the _collectAsset
// measured-delta over-credit that callback tokens would otherwise enable.
interface IReentrantSenderHook {
    function onSend(address to, uint256 amount) external;
}

contract MockERC20Reentrant {
    string public name = "Reentrant";
    string public symbol = "RE";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public hookEnabled;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function setHook(bool on) external {
        hookEnabled[msg.sender] = on;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 cur = allowance[from][msg.sender];
        require(cur >= amount, "RE: allowance");
        allowance[from][msg.sender] = cur - amount;
        // ERC-777 semantics: notify the sender first — the reentrancy window.
        if (hookEnabled[from]) {
            IReentrantSenderHook(from).onSend(to, amount);
        }
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(balanceOf[from] >= amount, "RE: balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}
