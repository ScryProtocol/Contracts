// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts-v5/governance/Governor.sol";
import "@openzeppelin/contracts-v5/governance/TimelockController.sol";
import "@openzeppelin/contracts-v5/governance/extensions/GovernorCountingSimple.sol";
import "@openzeppelin/contracts-v5/governance/extensions/GovernorTimelockControl.sol";
import "@openzeppelin/contracts-v5/governance/extensions/GovernorVotes.sol";
import "@openzeppelin/contracts-v5/governance/utils/IVotes.sol";
import "@openzeppelin/contracts-v5/utils/math/Math.sol";

contract PayETHGovernor is
    Governor,
    GovernorCountingSimple,
    GovernorVotes,
    GovernorTimelockControl
{
    uint48 private immutable _votingDelayBlocks;
    uint32 private immutable _votingPeriodBlocks;
    uint256 private immutable _proposalThresholdTokens;
    uint256 private immutable _quorumNumeratorValue;

    constructor(
        IVotes token_,
        TimelockController timelock_,
        uint48 votingDelayBlocks_,
        uint32 votingPeriodBlocks_,
        uint256 proposalThresholdTokens_,
        uint256 quorumNumeratorValue_
    )
        Governor("Pay.eth DAO Governor")
        GovernorVotes(token_)
        GovernorTimelockControl(timelock_)
    {
        require(votingPeriodBlocks_ > 0, "Voting period required");
        require(quorumNumeratorValue_ <= quorumDenominator(), "Invalid quorum");

        _votingDelayBlocks = votingDelayBlocks_;
        _votingPeriodBlocks = votingPeriodBlocks_;
        _proposalThresholdTokens = proposalThresholdTokens_;
        _quorumNumeratorValue = quorumNumeratorValue_;
    }

    function votingDelay() public view override returns (uint256) {
        return _votingDelayBlocks;
    }

    function votingPeriod() public view override returns (uint256) {
        return _votingPeriodBlocks;
    }

    function proposalThreshold() public view override returns (uint256) {
        return _proposalThresholdTokens;
    }

    function quorum(uint256 timepoint) public view override returns (uint256) {
        return
            Math.mulDiv(
                token().getPastTotalSupply(timepoint),
                _quorumNumeratorValue,
                quorumDenominator()
            );
    }

    function quorumNumerator() public view returns (uint256) {
        return _quorumNumeratorValue;
    }

    function quorumDenominator() public pure returns (uint256) {
        return 100;
    }

    function state(uint256 proposalId)
        public
        view
        override(Governor, GovernorTimelockControl)
        returns (ProposalState)
    {
        return super.state(proposalId);
    }

    function proposalNeedsQueuing(uint256 proposalId)
        public
        view
        override(Governor, GovernorTimelockControl)
        returns (bool)
    {
        return super.proposalNeedsQueuing(proposalId);
    }

    function _queueOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    )
        internal
        override(Governor, GovernorTimelockControl)
        returns (uint48)
    {
        return super._queueOperations(
            proposalId,
            targets,
            values,
            calldatas,
            descriptionHash
        );
    }

    function _executeOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) {
        super._executeOperations(
            proposalId,
            targets,
            values,
            calldatas,
            descriptionHash
        );
    }

    function _cancel(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    )
        internal
        override(Governor, GovernorTimelockControl)
        returns (uint256)
    {
        return super._cancel(targets, values, calldatas, descriptionHash);
    }

    function _executor()
        internal
        view
        override(Governor, GovernorTimelockControl)
        returns (address)
    {
        return super._executor();
    }
}
