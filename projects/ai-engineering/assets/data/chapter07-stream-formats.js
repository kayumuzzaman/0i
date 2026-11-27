window.CH7_STREAMS = {
 "provenance": "EXAMPLE: authored streams in each provider's documented wire format (checked 19 Nov 2026), not captured from a live API. IDs, token counts and the reply text are illustrative.",
 "prompt": "In one sentence: why pin a model version?",
 "streams": {
  "anthropic": {
   "label": "Claude Messages API",
   "request": {
    "method": "POST",
    "url": "https://api.anthropic.com/v1/messages",
    "headers": {
     "x-api-key": "<from ANTHROPIC_API_KEY>",
     "anthropic-version": "2026-10-21"
    },
    "body": {
     "model": "claude-opus-5-5",
     "max_tokens": 1024,
     "stream": true,
     "messages": [
      {
       "role": "user",
       "content": "In one sentence: why pin a model version?"
      }
     ]
    }
   },
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 18,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "thinking",
       "thinking": "",
       "signature": ""
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "thinking_delta",
       "thinking": ""
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "signature_delta",
       "signature": "EXAMPLE-signature"
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 1,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "ping",
     "data": {
      "type": "ping"
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": "Pinning"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": " a model ID"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": " keeps behaviour"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": " stable until you"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": " choose to test"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "text_delta",
       "text": " and move to a newer model."
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 1
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "end_turn",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 41
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "openai": {
   "label": "OpenAI Responses API",
   "request": {
    "method": "POST",
    "url": "https://api.openai.com/v1/responses",
    "headers": {
     "Authorization": "Bearer <from OPENAI_API_KEY>"
    },
    "body": {
     "model": "gpt-6.2-astra",
     "stream": true,
     "store": false,
     "input": [
      {
       "role": "user",
       "content": "In one sentence: why pin a model version?"
      }
     ]
    }
   },
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE01",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.in_progress",
     "data": {
      "type": "response.in_progress",
      "sequence_number": 1,
      "response": {
       "id": "resp_EXAMPLE01",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 2,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 3,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 4,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "in_progress",
       "role": "assistant",
       "content": []
      }
     }
    },
    {
     "event": "response.content_part.added",
     "data": {
      "type": "response.content_part.added",
      "sequence_number": 5,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": ""
      }
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 6,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": "Pinning"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 7,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " a model ID"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 8,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " keeps behaviour"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 9,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " stable until you"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 10,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " choose to test"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 11,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " and move to a newer model."
     }
    },
    {
     "event": "response.output_text.done",
     "data": {
      "type": "response.output_text.done",
      "sequence_number": 12,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
     }
    },
    {
     "event": "response.content_part.done",
     "data": {
      "type": "response.content_part.done",
      "sequence_number": 13,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 14,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "completed",
       "role": "assistant",
       "content": [
        {
         "type": "output_text",
         "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
        }
       ]
      }
     }
    },
    {
     "event": "response.completed",
     "data": {
      "type": "response.completed",
      "sequence_number": 15,
      "response": {
       "id": "resp_EXAMPLE01",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "completed",
       "usage": {
        "input_tokens": 17,
        "input_tokens_details": {
         "cached_tokens": 0
        },
        "output_tokens": 52,
        "output_tokens_details": {
         "reasoning_tokens": 34
        },
        "total_tokens": 69
       }
      }
     }
    }
   ]
  },
  "gemini": {
   "label": "Gemini Interactions API",
   "request": {
    "method": "POST",
    "url": "https://generativelanguage.googleapis.com/v1beta/interactions",
    "headers": {
     "x-goog-api-key": "<from GEMINI_API_KEY>"
    },
    "body": {
     "model": "gemini-4-hydrogen",
     "stream": true,
     "store": false,
     "input": "In one sentence: why pin a model version?"
    }
   },
   "events": [
    {
     "event": "interaction.created",
     "data": {
      "interaction": {
       "id": "v1_EXAMPLE01",
       "status": "in_progress",
       "object": "interaction",
       "model": "gemini-4-hydrogen"
      },
      "event_type": "interaction.created"
     }
    },
    {
     "event": "interaction.status_update",
     "data": {
      "interaction_id": "v1_EXAMPLE01",
      "status": "in_progress",
      "event_type": "interaction.status_update"
     }
    },
    {
     "event": "step.start",
     "data": {
      "index": 0,
      "step": {
       "type": "thought"
      },
      "event_type": "step.start"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 0,
      "delta": {
       "signature": "EXAMPLE-signature",
       "type": "thought_signature"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.stop",
     "data": {
      "index": 0,
      "event_type": "step.stop"
     }
    },
    {
     "event": "step.start",
     "data": {
      "index": 1,
      "step": {
       "type": "model_output"
      },
      "event_type": "step.start"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": "Pinning",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": " a model ID",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": " keeps behaviour",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": " stable until you",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": " choose to test",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.delta",
     "data": {
      "index": 1,
      "delta": {
       "text": " and move to a newer model.",
       "type": "text"
      },
      "event_type": "step.delta"
     }
    },
    {
     "event": "step.stop",
     "data": {
      "index": 1,
      "event_type": "step.stop"
     }
    },
    {
     "event": "interaction.completed",
     "data": {
      "interaction": {
       "id": "v1_EXAMPLE01",
       "status": "completed",
       "usage": {
        "total_tokens": 61,
        "total_input_tokens": 12,
        "total_cached_tokens": 0,
        "total_output_tokens": 18,
        "total_tool_use_tokens": 0,
        "total_thought_tokens": 31
       },
       "object": "interaction",
       "model": "gemini-4-hydrogen"
      },
      "event_type": "interaction.completed"
     }
    },
    {
     "event": "done",
     "data": "[DONE]"
    }
   ]
  },
  "compatible": {
   "label": "OpenAI-compatible Chat Completions (local Ollama)",
   "request": {
    "method": "POST",
    "url": "http://localhost:11434/v1/chat/completions",
    "headers": {
     "Authorization": "Bearer ollama (ignored)"
    },
    "body": {
     "model": "llama3.2:1b",
     "stream": true,
     "stream_options": {
      "include_usage": true
     },
     "messages": [
      {
       "role": "user",
       "content": "In one sentence: why pin a model version?"
      }
     ]
    }
   },
   "events": [
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "role": "assistant",
         "content": "Pinning"
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "content": " a model ID"
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "content": " keeps behaviour"
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "content": " stable until you"
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "content": " choose to test"
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {
         "content": " and move to a newer model."
        },
        "finish_reason": null
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [
       {
        "index": 0,
        "delta": {},
        "finish_reason": "stop"
       }
      ]
     }
    },
    {
     "event": null,
     "data": {
      "id": "chatcmpl-EXAMPLE01",
      "object": "chat.completion.chunk",
      "created": 1795000000,
      "model": "llama3.2:1b",
      "choices": [],
      "usage": {
       "prompt_tokens": 21,
       "completion_tokens": 19,
       "total_tokens": 40
      }
     }
    },
    {
     "event": null,
     "data": "[DONE]"
    }
   ]
  },
  "anthropic-json": {
   "label": "Claude structured output",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE02",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 64,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "ping",
     "data": {
      "type": "ping"
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": "{\"tip\": \"Pin"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " the model ID"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " and test upgrades\","
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " \"risk\": \"low\"}"
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "end_turn",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 22
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "openai-json": {
   "label": "OpenAI structured output",
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE02",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.in_progress",
     "data": {
      "type": "response.in_progress",
      "sequence_number": 1,
      "response": {
       "id": "resp_EXAMPLE02",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 2,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 3,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 4,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "in_progress",
       "role": "assistant",
       "content": []
      }
     }
    },
    {
     "event": "response.content_part.added",
     "data": {
      "type": "response.content_part.added",
      "sequence_number": 5,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": ""
      }
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 6,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": "{\"tip\": \"Pin"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 7,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " the model ID"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 8,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " and test upgrades\","
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 9,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " \"risk\": \"low\"}"
     }
    },
    {
     "event": "response.output_text.done",
     "data": {
      "type": "response.output_text.done",
      "sequence_number": 10,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "text": "{\"tip\": \"Pin the model ID and test upgrades\", \"risk\": \"low\"}"
     }
    },
    {
     "event": "response.content_part.done",
     "data": {
      "type": "response.content_part.done",
      "sequence_number": 11,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": "{\"tip\": \"Pin the model ID and test upgrades\", \"risk\": \"low\"}"
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 12,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "completed",
       "role": "assistant",
       "content": [
        {
         "type": "output_text",
         "text": "{\"tip\": \"Pin the model ID and test upgrades\", \"risk\": \"low\"}"
        }
       ]
      }
     }
    },
    {
     "event": "response.completed",
     "data": {
      "type": "response.completed",
      "sequence_number": 13,
      "response": {
       "id": "resp_EXAMPLE02",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "completed",
       "usage": {
        "input_tokens": 61,
        "input_tokens_details": {
         "cached_tokens": 0
        },
        "output_tokens": 30,
        "output_tokens_details": {
         "reasoning_tokens": 12
        },
        "total_tokens": 91
       }
      }
     }
    }
   ]
  },
  "anthropic-tool": {
   "label": "Claude, a tool call",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE07",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 410,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": "I'll look that up."
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 1,
      "content_block": {
       "type": "tool_use",
       "id": "toolu_EXAMPLE01",
       "name": "lookup_model",
       "input": {}
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "input_json_delta",
       "partial_json": ""
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "input_json_delta",
       "partial_json": "{\"alias\": \"def"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 1,
      "delta": {
       "type": "input_json_delta",
       "partial_json": "ault\"}"
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 1
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "tool_use",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 38
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "openai-tool": {
   "label": "OpenAI, a function call",
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE07",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 1,
      "output_index": 0,
      "item": {
       "id": "fc_EXAMPLE01",
       "type": "function_call",
       "call_id": "call_EXAMPLE01",
       "name": "lookup_model",
       "arguments": ""
      }
     }
    },
    {
     "event": "response.function_call_arguments.delta",
     "data": {
      "type": "response.function_call_arguments.delta",
      "sequence_number": 2,
      "item_id": "fc_EXAMPLE01",
      "output_index": 0,
      "delta": "{\"alias\": \"def"
     }
    },
    {
     "event": "response.function_call_arguments.delta",
     "data": {
      "type": "response.function_call_arguments.delta",
      "sequence_number": 3,
      "item_id": "fc_EXAMPLE01",
      "output_index": 0,
      "delta": "ault\"}"
     }
    },
    {
     "event": "response.function_call_arguments.done",
     "data": {
      "type": "response.function_call_arguments.done",
      "sequence_number": 4,
      "item_id": "fc_EXAMPLE01",
      "output_index": 0,
      "arguments": "{\"alias\": \"default\"}"
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 5,
      "output_index": 0,
      "item": {
       "id": "fc_EXAMPLE01",
       "type": "function_call",
       "call_id": "call_EXAMPLE01",
       "name": "lookup_model",
       "arguments": "{\"alias\": \"default\"}"
      }
     }
    },
    {
     "event": "response.completed",
     "data": {
      "type": "response.completed",
      "sequence_number": 6,
      "response": {
       "id": "resp_EXAMPLE07",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [
        {
         "id": "fc_EXAMPLE01",
         "type": "function_call",
         "call_id": "call_EXAMPLE01",
         "name": "lookup_model",
         "arguments": "{\"alias\": \"default\"}"
        }
       ],
       "status": "completed",
       "usage": {
        "input_tokens": 402,
        "input_tokens_details": {
         "cached_tokens": 0
        },
        "output_tokens": 30,
        "output_tokens_details": {
         "reasoning_tokens": 12
        },
        "total_tokens": 432
       }
      }
     }
    }
   ]
  },
  "anthropic-cache-1": {
   "label": "Claude, turn 1: the prefix is written to the cache",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE03",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 0,
        "cache_creation_input_tokens": 6020,
        "cache_read_input_tokens": 0,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "ping",
     "data": {
      "type": "ping"
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": "Pinning"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " a model ID"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " keeps behaviour"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " stable until you"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " choose to test"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " and move to a newer model."
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "end_turn",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 41
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "anthropic-cache-2": {
   "label": "Claude, turn 2: the prefix is read from the cache",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE04",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 0,
        "cache_creation_input_tokens": 65,
        "cache_read_input_tokens": 6020,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "ping",
     "data": {
      "type": "ping"
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": "Pinning"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " a model ID"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " keeps behaviour"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " stable until you"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " choose to test"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " and move to a newer model."
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "end_turn",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 41
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "openai-cache-1": {
   "label": "OpenAI, turn 1: nothing cached yet",
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE03",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.in_progress",
     "data": {
      "type": "response.in_progress",
      "sequence_number": 1,
      "response": {
       "id": "resp_EXAMPLE03",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 2,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 3,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 4,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "in_progress",
       "role": "assistant",
       "content": []
      }
     }
    },
    {
     "event": "response.content_part.added",
     "data": {
      "type": "response.content_part.added",
      "sequence_number": 5,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": ""
      }
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 6,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": "Pinning"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 7,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " a model ID"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 8,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " keeps behaviour"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 9,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " stable until you"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 10,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " choose to test"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 11,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " and move to a newer model."
     }
    },
    {
     "event": "response.output_text.done",
     "data": {
      "type": "response.output_text.done",
      "sequence_number": 12,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
     }
    },
    {
     "event": "response.content_part.done",
     "data": {
      "type": "response.content_part.done",
      "sequence_number": 13,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 14,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "completed",
       "role": "assistant",
       "content": [
        {
         "type": "output_text",
         "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
        }
       ]
      }
     }
    },
    {
     "event": "response.completed",
     "data": {
      "type": "response.completed",
      "sequence_number": 15,
      "response": {
       "id": "resp_EXAMPLE03",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "completed",
       "usage": {
        "input_tokens": 6020,
        "input_tokens_details": {
         "cached_tokens": 0
        },
        "output_tokens": 52,
        "output_tokens_details": {
         "reasoning_tokens": 34
        },
        "total_tokens": 6072
       }
      }
     }
    }
   ]
  },
  "openai-cache-2": {
   "label": "OpenAI, turn 2: the shared prefix is a cache hit",
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE04",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.in_progress",
     "data": {
      "type": "response.in_progress",
      "sequence_number": 1,
      "response": {
       "id": "resp_EXAMPLE04",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 2,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 3,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 4,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "in_progress",
       "role": "assistant",
       "content": []
      }
     }
    },
    {
     "event": "response.content_part.added",
     "data": {
      "type": "response.content_part.added",
      "sequence_number": 5,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": ""
      }
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 6,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": "Pinning"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 7,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " a model ID"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 8,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " keeps behaviour"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 9,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " stable until you"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 10,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " choose to test"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 11,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " and move to a newer model."
     }
    },
    {
     "event": "response.output_text.done",
     "data": {
      "type": "response.output_text.done",
      "sequence_number": 12,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
     }
    },
    {
     "event": "response.content_part.done",
     "data": {
      "type": "response.content_part.done",
      "sequence_number": 13,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 14,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "completed",
       "role": "assistant",
       "content": [
        {
         "type": "output_text",
         "text": "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
        }
       ]
      }
     }
    },
    {
     "event": "response.completed",
     "data": {
      "type": "response.completed",
      "sequence_number": 15,
      "response": {
       "id": "resp_EXAMPLE04",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "completed",
       "usage": {
        "input_tokens": 6085,
        "input_tokens_details": {
         "cached_tokens": 6020
        },
        "output_tokens": 52,
        "output_tokens_details": {
         "reasoning_tokens": 34
        },
        "total_tokens": 6137
       }
      }
     }
    }
   ]
  },
  "anthropic-length": {
   "label": "Claude, cut off by max_tokens",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE05",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 18,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "content_block_start",
     "data": {
      "type": "content_block_start",
      "index": 0,
      "content_block": {
       "type": "text",
       "text": ""
      }
     }
    },
    {
     "event": "ping",
     "data": {
      "type": "ping"
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": "Pinning"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " a model ID"
      }
     }
    },
    {
     "event": "content_block_delta",
     "data": {
      "type": "content_block_delta",
      "index": 0,
      "delta": {
       "type": "text_delta",
       "text": " keeps behaviour"
      }
     }
    },
    {
     "event": "content_block_stop",
     "data": {
      "type": "content_block_stop",
      "index": 0
     }
    },
    {
     "event": "message_delta",
     "data": {
      "type": "message_delta",
      "delta": {
       "stop_reason": "max_tokens",
       "stop_sequence": null
      },
      "usage": {
       "output_tokens": 8
      }
     }
    },
    {
     "event": "message_stop",
     "data": {
      "type": "message_stop"
     }
    }
   ]
  },
  "openai-incomplete": {
   "label": "OpenAI, cut off by max_output_tokens",
   "events": [
    {
     "event": "response.created",
     "data": {
      "type": "response.created",
      "sequence_number": 0,
      "response": {
       "id": "resp_EXAMPLE05",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.in_progress",
     "data": {
      "type": "response.in_progress",
      "sequence_number": 1,
      "response": {
       "id": "resp_EXAMPLE05",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "in_progress"
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 2,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.done",
     "data": {
      "type": "response.output_item.done",
      "sequence_number": 3,
      "output_index": 0,
      "item": {
       "id": "rs_EXAMPLE01",
       "type": "reasoning",
       "summary": []
      }
     }
    },
    {
     "event": "response.output_item.added",
     "data": {
      "type": "response.output_item.added",
      "sequence_number": 4,
      "output_index": 1,
      "item": {
       "id": "msg_EXAMPLE01",
       "type": "message",
       "status": "in_progress",
       "role": "assistant",
       "content": []
      }
     }
    },
    {
     "event": "response.content_part.added",
     "data": {
      "type": "response.content_part.added",
      "sequence_number": 5,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "part": {
       "type": "output_text",
       "text": ""
      }
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 6,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": "Pinning"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 7,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " a model ID"
     }
    },
    {
     "event": "response.output_text.delta",
     "data": {
      "type": "response.output_text.delta",
      "sequence_number": 8,
      "item_id": "msg_EXAMPLE01",
      "output_index": 1,
      "content_index": 0,
      "delta": " keeps behaviour"
     }
    },
    {
     "event": "response.incomplete",
     "data": {
      "type": "response.incomplete",
      "sequence_number": 9,
      "response": {
       "id": "resp_EXAMPLE05",
       "object": "response",
       "model": "gpt-6.2-astra",
       "output": [],
       "status": "incomplete",
       "incomplete_details": {
        "reason": "max_output_tokens"
       },
       "usage": {
        "input_tokens": 17,
        "input_tokens_details": {
         "cached_tokens": 0
        },
        "output_tokens": 16,
        "output_tokens_details": {
         "reasoning_tokens": 8
        },
        "total_tokens": 33
       }
      }
     }
    }
   ]
  },
  "anthropic-overloaded": {
   "label": "Claude, an error after the HTTP 200",
   "events": [
    {
     "event": "message_start",
     "data": {
      "type": "message_start",
      "message": {
       "id": "msg_EXAMPLE06",
       "type": "message",
       "role": "assistant",
       "content": [],
       "model": "claude-opus-5-5",
       "stop_reason": null,
       "stop_sequence": null,
       "usage": {
        "input_tokens": 18,
        "output_tokens": 1
       }
      }
     }
    },
    {
     "event": "error",
     "data": {
      "type": "error",
      "error": {
       "type": "overloaded_error",
       "message": "Overloaded"
      }
     }
    }
   ]
  }
 }
};
