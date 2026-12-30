"""Lab 23 Checkpoint Tests (Python).

Mirrors code/ts/labs/23/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

from bookrun.target import load

lab_mod = load("browser_agent_navigator")


def test_checkpoint_1_parses_page_structure_and_finds_nodes() -> None:
    sample_page = {
        "url": "https://kestrel.internal/admin/settings",
        "title": "Admin Settings",
        "nodes": [
            {"id": "node-1", "role": "heading", "name": "System Config", "isActionable": False},
            {"id": "node-2", "role": "textbox", "name": "Cluster Name", "value": "us-east-prod", "isActionable": True},
            {"id": "node-3", "role": "textbox", "name": "Max Replicas", "value": "10", "isActionable": True},
            {"id": "node-4", "role": "button", "name": "Submit Changes", "isActionable": True},
        ],
    }

    nav = lab_mod.BrowserAgentNavigator()
    nav.navigate(sample_page)

    page = nav.get_current_page()
    assert page is not None
    assert page["title"] == "Admin Settings"

    heading = nav.find_node("heading", "System Config")
    assert heading is not None
    assert heading["id"] == "node-1"

    box = nav.find_node("textbox", "Cluster")
    assert box is not None
    assert box["id"] == "node-2"
    assert box["value"] == "us-east-prod"


def test_checkpoint_2_collects_information_and_fills_fields() -> None:
    sample_page = {
        "url": "https://kestrel.internal/admin/settings",
        "title": "Admin Settings",
        "nodes": [
            {"id": "node-1", "role": "heading", "name": "System Config", "isActionable": False},
            {"id": "node-2", "role": "textbox", "name": "Cluster Name", "value": "us-east-prod", "isActionable": True},
            {"id": "node-3", "role": "textbox", "name": "Max Replicas", "value": "10", "isActionable": True},
            {"id": "node-4", "role": "button", "name": "Submit Changes", "isActionable": True},
        ],
    }

    nav = lab_mod.BrowserAgentNavigator()
    nav.navigate(sample_page)

    fields = nav.collect_fields()
    assert fields["Cluster Name"] == "us-east-prod"
    assert fields["Max Replicas"] == "10"

    fill_res = nav.execute_action({
        "action": "fill",
        "targetId": "node-3",
        "payload": "25",
    })
    assert fill_res["success"] is True
    assert nav.collect_fields()["Max Replicas"] == "25"

    # A heading is not actionable, so filling it is refused and changes nothing.
    refused = nav.execute_action({
        "action": "fill",
        "targetId": "node-1",
        "payload": "Owned",
    })
    assert refused["success"] is False
    assert "System Config" not in nav.collect_fields()


def test_checkpoint_3_blocks_sensitive_submission_until_human_approves() -> None:
    sample_page = {
        "url": "https://kestrel.internal/admin/settings",
        "title": "Admin Settings",
        "nodes": [
            {"id": "node-1", "role": "heading", "name": "System Config", "isActionable": False},
            {"id": "node-2", "role": "textbox", "name": "Cluster Name", "value": "us-east-prod", "isActionable": True},
            {"id": "node-3", "role": "textbox", "name": "Max Replicas", "value": "10", "isActionable": True},
            {"id": "node-4", "role": "button", "name": "Submit Changes", "isActionable": True},
        ],
    }

    nav = lab_mod.BrowserAgentNavigator()
    nav.navigate(sample_page)

    submit_blocked = nav.execute_action(
        {"action": "submit", "targetId": "node-4"},
        is_approved=False,
    )
    assert submit_blocked["success"] is False
    assert submit_blocked["requiresApproval"] is True
    assert "requires human approval" in submit_blocked["message"]

    submit_allowed = nav.execute_action(
        {"action": "submit", "targetId": "node-4"},
        is_approved=True,
    )
    assert submit_allowed["success"] is True
    assert "Executed authorized action" in submit_allowed["message"]
