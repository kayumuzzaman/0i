"""The shared agent & tool layer, Python track.

Import from a lab, an exercise, or a project:

    from shared.agents import ToolRegistry, ToolDefinition, ToolCall, ToolResult
"""

from shared.agents.agents import (
    AgentMessage,
    AgentState,
    AgentStatus,
    MockAgentProvider,
    ResponsesItem,
    Role,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
    ToolResult,
    ValidationResult,
    from_responses_items,
    to_anthropic_tools,
    to_openai_tools,
    to_responses_function_call,
    to_responses_function_call_output,
    to_responses_items,
    to_responses_tools,
    validate_arguments,
)

__all__ = [
    "AgentMessage",
    "AgentState",
    "AgentStatus",
    "MockAgentProvider",
    "ResponsesItem",
    "Role",
    "ToolCall",
    "ToolDefinition",
    "ToolRegistry",
    "ToolResult",
    "ValidationResult",
    "from_responses_items",
    "to_anthropic_tools",
    "to_openai_tools",
    "to_responses_function_call",
    "to_responses_function_call_output",
    "to_responses_items",
    "to_responses_tools",
    "validate_arguments",
]
