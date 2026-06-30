// SPDX-License-Identifier: MIT
pragma solidity 0.7.6;
pragma abicoder v2;

import "@openzeppelin/contracts/math/SafeMath.sol";

contract MockMorpheusOracle {
    using SafeMath for uint256;

    struct Feed {
        string apiEndpoint;
        string apiEndpointPath;
        uint256 value;
        uint256 timestamp;
        uint256 decimals;
        string valueString;
        uint256 support;
    }

    Feed[] public feeds;

    event FeedRequested(uint256 indexed feedId, string apiEndpoint, string apiEndpointPath, uint256 decimals, uint256 bounty);
    event FeedSupported(uint256 indexed feedId, uint256 value);

    function requestFeeds(
        string[] calldata APIendpoint,
        string[] calldata APIendpointPath,
        uint256[] calldata decimals,
        uint256[] calldata bounties
    ) external payable returns (uint256[] memory requestedFeeds) {
        require(APIendpoint.length == APIendpointPath.length, "Length mismatch");
        require(APIendpoint.length == decimals.length, "Length mismatch");
        require(APIendpoint.length == bounties.length, "Length mismatch");

        uint256 totalBounty;
        requestedFeeds = new uint256[](APIendpoint.length);

        for (uint256 i = 0; i < APIendpoint.length; i++) {
            totalBounty = totalBounty.add(bounties[i]);
            feeds.push(Feed({
                apiEndpoint: APIendpoint[i],
                apiEndpointPath: APIendpointPath[i],
                value: 0,
                timestamp: 0,
                decimals: decimals[i],
                valueString: "",
                support: bounties[i]
            }));

            requestedFeeds[i] = feeds.length - 1;
            emit FeedRequested(requestedFeeds[i], APIendpoint[i], APIendpointPath[i], decimals[i], bounties[i]);
        }

        require(msg.value >= totalBounty, "Msg.value does not meet bounties");
    }

    function supportFeeds(uint256[] calldata feedIds, uint256[] calldata values) external payable {
        require(feedIds.length == values.length, "Length mismatch");
        uint256 totalSupport;
        for (uint256 i = 0; i < feedIds.length; i++) {
            feeds[feedIds[i]].support = feeds[feedIds[i]].support.add(values[i]);
            totalSupport = totalSupport.add(values[i]);
            emit FeedSupported(feedIds[i], values[i]);
        }
        require(msg.value >= totalSupport, "Msg.value does not meet support values");
    }

    function setFeed(uint256 feedId, uint256 value, uint256 decimals, string calldata valueString) external {
        feeds[feedId].value = value;
        feeds[feedId].timestamp = block.timestamp;
        feeds[feedId].decimals = decimals;
        feeds[feedId].valueString = valueString;
    }

    function setFeedWithTimestamp(uint256 feedId, uint256 value, uint256 timestamp, uint256 decimals, string calldata valueString) external {
        feeds[feedId].value = value;
        feeds[feedId].timestamp = timestamp;
        feeds[feedId].decimals = decimals;
        feeds[feedId].valueString = valueString;
    }

    function feedCount() external view returns (uint256) {
        return feeds.length;
    }

    function getFeed(uint256 feedId) external view returns (uint256, uint256, uint256, string memory) {
        Feed memory feed = feeds[feedId];
        return (feed.value, feed.timestamp, feed.decimals, feed.valueString);
    }
}
