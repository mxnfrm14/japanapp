# Rederive learning log

## D1. Getting learning material to a learner while keeping privileged access controlled
struggled with: Initially described input methods and matching behavior rather than the path between browser and database. Needed prompts to distinguish an endpoint or a 403 response from evidence of identity. Confused row-level authorization with token verification; a signature explanation and a choice made the distinction concrete.
found on their own: REST API between browser and collection; environment variable storage on the server; JWT sent in the request header.
did well: Kept the database password on the server once browser exposure was raised. Recognized that an expired token must be rejected.
did ok: Selected signature verification after a direct explanation; revisit authentication versus authorization later. Shared client request/error handling was not explored in this exercise.
