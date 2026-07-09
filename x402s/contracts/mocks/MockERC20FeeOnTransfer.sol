// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// A deflationary / fee-on-transfer token: every transfer burns `feeBps` basis
// points, so the recipient receives less than the sender sent. Used to verify
// the channel contract credits only the amount actually received.
contract MockERC20FeeOnTransfer {
    string public name = "FeeToken";
    string public symbol = "FEE";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    uint256 public immutable feeBps;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(uint256 _feeBps) {
        require(_feeBps < 10000, "fee too high");
        feeBps = _feeBps;
    }

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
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
        uint256 current = allowance[from][msg.sender];
        require(current >= amount, "FEE: allowance");
        allowance[from][msg.sender] = current - amount;
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "FEE: zero to");
        uint256 bal = balanceOf[from];
        require(bal >= amount, "FEE: balance");
        uint256 fee = (amount * feeBps) / 10000;
        uint256 net = amount - fee;
        balanceOf[from] = bal - amount;
        balanceOf[to] += net;
        totalSupply -= fee; // burn the fee
        emit Transfer(from, to, net);
    }
}
