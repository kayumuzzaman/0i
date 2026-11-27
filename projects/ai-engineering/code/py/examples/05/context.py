"""EXAMPLE token counts. A real app reads them from the API's usage fields."""

window = 8192
reply = 1024
system = 600
turns = [900, 1300, 1100, 1600, 1500, 1400]

print(f"window {window}; {reply} reserved for the reply")
# region history
input_tokens = system
for i, added in enumerate(turns, start=1):
    input_tokens += added  # every earlier turn is sent again
    left = window - input_tokens - reply
    note = "  <- does not fit" if left < 0 else ""
    print(f"turn {i}: input {input_tokens}, left {left}{note}")
# endregion history
