// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts-v5/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts-v5/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts-v5/token/ERC20/extensions/ERC20Votes.sol";
import "@openzeppelin/contracts-v5/utils/Nonces.sol";
import "@openzeppelin/contracts-v5/utils/ReentrancyGuard.sol";
interface IERC721 {
    function ownerOf(uint256 tokenId) external view returns (address);
}
contract PayETHDAO is ERC20, ERC20Permit, ERC20Votes, ReentrancyGuard {

    enum SaleState { Active, Successful }

    uint256 public constant SALE_GOAL = 2000 ether;
    uint256 public constant PAY_SUPPLY = 10000000 ether;
    uint256 public constant milestone1 = 700 ether;
    uint256 public constant milestone2 = 1200 ether;
    uint256 public constant milestone3 = 1500 ether;
    uint256 public constant REFERRAL_BPS = 1000;
    uint256 public constant BPS_DENOMINATOR = 10000;
    address payable public treasury;
    uint256 public totalRaised;
    uint256 public totalClaimedPay;
    uint256 public totalContributionClaimed;
    uint256 public totalReferralRewardsReserved;
    uint256 public totalReferralRewardsClaimed;
    uint256 public contributors;
    // address for receiving proceeds by pr0 to sell the ENS to DAO treasury
    address public pr0 = 0x9D31e30003f253563Ff108BC60B16Fdf2c93abb5;
    uint256 public countdown;
    mapping(address => uint256) public contributions;
    mapping(address => uint256) public claimedPay;
    mapping(address => address) public referrerOf;
    mapping(address => uint256) public pendingReferralRewards;
    mapping(address => uint256) public claimedReferralRewards;
    mapping(address => uint256) public referralRewardsByContributor;

    event ContributionReceived(
        address indexed contributor,
        uint256 acceptedAmount,
        uint256 refundedAmount,
        uint256 totalRaised
    );
    event ReferrerRegistered(address indexed contributor, address indexed referrer);
    event ReferralRewardAccrued(
        address indexed referrer,
        address indexed contributor,
        uint256 amount
    );
    event ReferralRewardReversed(
        address indexed referrer,
        address indexed contributor,
        uint256 amount
    );
    event ReferralRewardClaimed(address indexed referrer, uint256 amount);
    event RefundWithdrawn(address indexed contributor, uint256 amount);
    event PayClaimed(address indexed contributor, uint256 amount);
    event ProceedsWithdrawn(address indexed treasury, uint256 amount);

    modifier onlyTreasury() {
        require(msg.sender == treasury, "Only treasury");
        _;
    }

    constructor(address payable _treasury)
        ERC20("Pay.eth DAO", "PAY")
        ERC20Permit("Pay.eth DAO")
    {
        require(_treasury != address(0), "Treasury required");

        treasury = _treasury;
    }

    receive() external payable nonReentrant {
        _contribute(msg.sender, msg.value, address(0));
    }

    function contribute() external payable nonReentrant {
        _contribute(msg.sender, msg.value, address(0));
    }

    function contribute(address referrer) external payable nonReentrant {
        _contribute(msg.sender, msg.value, referrer);
    }

    function saleState() public view returns (SaleState) {
        if (totalRaised == SALE_GOAL || (countdown > 0 && block.timestamp >= countdown)) {
            return SaleState.Successful;
        }

        return SaleState.Active;
    }

    function remainingToGoal() public view returns (uint256) {
        return SALE_GOAL - totalRaised;
    }

    function previewPay(address contributor) public view returns (uint256) {
        uint256 contribution = contributions[contributor];
        return (contribution * PAY_SUPPLY) / SALE_GOAL;
    }

    function previewReferralReward(address account) public view returns (uint256) {
        return pendingReferralRewards[account];
    }

    function withdrawRefund() external nonReentrant {
        require(totalRaised < milestone1, "Sale has filled");
        uint256 contribution = contributions[msg.sender];
        require(contribution > 0, "No contribution to refund");

        _reverseReferralReward(msg.sender);
        totalRaised -= contribution;
        contributions[msg.sender] = 0;
        contributors -= 1;

        _safeTransferETH(msg.sender, contribution);

        emit RefundWithdrawn(msg.sender, contribution);
    }

    function claimPay() external nonReentrant {
        require(totalRaised >= milestone1, "Sale has not filled");
        _claimPay(msg.sender);
    }

    function claimPayAndDelegate(address delegatee) external nonReentrant {
        require(totalRaised >= milestone1, "Sale has not filled");
        _claimPay(msg.sender);
        _delegate(msg.sender, delegatee);
    }

    function claimReferralReward() external nonReentrant returns (uint256 amount) {
        require(totalRaised >= milestone1, "Sale has not filled");
        amount = pendingReferralRewards[msg.sender];
        require(amount > 0, "Nothing to claim");

        pendingReferralRewards[msg.sender] = 0;
        claimedReferralRewards[msg.sender] += amount;
        totalReferralRewardsReserved -= amount;
        totalReferralRewardsClaimed += amount;

        _safeTransferETH(msg.sender, amount);

        emit ReferralRewardClaimed(msg.sender, amount);
    }

    function withdrawProceeds() external nonReentrant {
        require(IERC721(0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85).ownerOf(54215408748466416814800056301656890989219493722938993377761025665929920083350) == treasury, "Treasury must own ENS NFT");
        require(totalRaised >= milestone1, "Sale has not filled");
        uint256 amount = address(this).balance - totalReferralRewardsReserved;
        _safeTransferETH(pr0, amount);

        emit ProceedsWithdrawn(pr0, amount);
    }

    function _contribute(address contributor, uint256 amount, address referrer) internal {
        require(saleState() == SaleState.Active, "Sale is not active");
        require(amount > 0, "Contribution required");

        _registerReferrer(contributor, referrer);

        if (contributions[contributor] == 0) {
            contributors += 1;
        }

        uint256 remaining = SALE_GOAL - totalRaised;
        uint256 acceptedAmount = amount;
        uint256 refundedAmount = 0;

        if (acceptedAmount > remaining) {
            acceptedAmount = remaining;
            refundedAmount = amount - remaining;
        }

        contributions[contributor] += acceptedAmount;
        totalRaised += acceptedAmount;
        _accrueReferralReward(contributor, acceptedAmount);

        if (refundedAmount > 0) {
            _safeTransferETH(contributor, refundedAmount);
        }

        emit ContributionReceived(
            contributor,
            acceptedAmount,
            refundedAmount,
            totalRaised
        );
    }

    function _claimPay(address account) internal returns (uint256 amount) {
        uint256 contribution = contributions[account];
        require(contribution > 0, "No contribution");
        amount = previewPay(account);
        contributions[account] = 0;

        require(amount > 0, "Nothing to claim");

        claimedPay[account] += amount;
        totalContributionClaimed += contribution;
        totalClaimedPay += amount;

        _mint(account, amount);

        emit PayClaimed(account, amount);
    }

    function _registerReferrer(address contributor, address referrer) internal {
        if (referrer == address(0)) {
            return;
        }

        require(referrer != contributor, "Invalid referrer");

        address existingReferrer = referrerOf[contributor];
        if (existingReferrer == address(0)) {
            referrerOf[contributor] = referrer;
            emit ReferrerRegistered(contributor, referrer);
            return;
        }

        require(existingReferrer == referrer, "Referrer already set");
    }

    function _accrueReferralReward(address contributor, uint256 acceptedAmount) internal {
        if (acceptedAmount == 0) {
            return;
        }

        address referrer = referrerOf[contributor];
        if (referrer == address(0)) {
            return;
        }

        uint256 reward = (acceptedAmount * REFERRAL_BPS) / BPS_DENOMINATOR;
        if (reward == 0) {
            return;
        }

        pendingReferralRewards[referrer] += reward;
        referralRewardsByContributor[contributor] += reward;
        totalReferralRewardsReserved += reward;

        emit ReferralRewardAccrued(referrer, contributor, reward);
    }

    function _reverseReferralReward(address contributor) internal {
        uint256 reward = referralRewardsByContributor[contributor];
        if (reward == 0) {
            return;
        }

        address referrer = referrerOf[contributor];
        if (referrer != address(0)) {
            pendingReferralRewards[referrer] -= reward;
            emit ReferralRewardReversed(referrer, contributor, reward);
        }

        referralRewardsByContributor[contributor] = 0;
        totalReferralRewardsReserved -= reward;
    }

    function _safeTransferETH(address recipient, uint256 amount) internal {
        (bool success, ) = recipient.call{value: amount}("");
        require(success, "ETH transfer failed");
    }

    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Votes)
    {
        super._update(from, to, value);
    }

    function nonces(address owner)
        public
        view
        override(ERC20Permit, Nonces)
        returns (uint256)
    {
        return super.nonces(owner);
    }
    function changeTreasury(address payable newTreasury) external onlyTreasury {
        require(newTreasury != address(0), "Invalid treasury");
        treasury = newTreasury;
    }

    function startCountdown() external {
        require(countdown == 0, "Countdown already started");
        require(totalRaised >= milestone1, "Sale has not filled");
        countdown = block.timestamp + 28 days;
    }
}
