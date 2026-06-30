// SPDX-License-Identifier: MIT
pragma solidity 0.7.6;

contract MockOOFOracle {
    struct Feed {
        uint256 value;
        uint256 timestamp;
        uint256 decimals;
    }

    mapping(uint256 => Feed) public feeds;

    function setFeed(uint256 feedId, uint256 value, uint256 decimals) external {
        feeds[feedId] = Feed({
            value: value,
            timestamp: block.timestamp,
            decimals: decimals
        });
    }

    function setFeedWithTimestamp(uint256 feedId, uint256 value, uint256 timestamp, uint256 decimals) external {
        feeds[feedId] = Feed({
            value: value,
            timestamp: timestamp,
            decimals: decimals
        });
    }

    function getFeed(uint256 feedId) external view returns (uint256, uint256, uint256) {
        Feed memory feed = feeds[feedId];
        return (feed.value, feed.timestamp, feed.decimals);
    }
}
