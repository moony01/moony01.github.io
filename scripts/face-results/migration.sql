-- Additive migration for the existing 90/95 home gateway. No changes to
-- identity, profile, legacy data, comment permissions or the 18 home operations.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
SET LOCAL search_path=pg_catalog,pg_temp;
-- Only the pinned home service may use this RPC. Abort on a different
-- owner or privilege baseline instead of changing a pre-existing grant.
DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='home89_owner' AND NOT rolcanlogin)
    OR has_schema_privilege('home89_owner','public','CREATE')
    OR has_table_privilege('home89_owner','home89.gateway_secret','SELECT')
    OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='moony121_face')
    OR to_regprocedure('public.moony90_home(integer,jsonb)') IS NULL
    THEN RAISE object_not_in_prerequisite_state;
  END IF;
END
$preflight$;
CREATE TABLE home89.face_results (
  uid uuid NOT NULL REFERENCES home89.account(uid) ON DELETE CASCADE,
  test_id text NOT NULL CHECK (test_id IN ('kpopface','sanggyeonrye-test')),
  completion_id uuid NOT NULL,
  result_type text,
  display_name text,
  saved_at timestamptz,
  PRIMARY KEY(uid,test_id),
  CHECK ((result_type IS NULL AND display_name IS NULL AND saved_at IS NULL) OR
         (result_type IS NOT NULL AND display_name IS NOT NULL AND saved_at IS NOT NULL))
);
REVOKE ALL ON home89.face_results FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE home89.face_results OWNER TO home89_owner;

-- Retain only the key of each accepted completion, including superseded and
-- deleted ones. No historical result values or dates are kept here.
CREATE TABLE home89.face_receipts (
  uid uuid NOT NULL REFERENCES home89.account(uid) ON DELETE CASCADE,
  test_id text NOT NULL CHECK (test_id IN ('kpopface','sanggyeonrye-test')),
  completion_id uuid NOT NULL,
  PRIMARY KEY(uid,test_id,completion_id)
);
REVOKE ALL ON home89.face_receipts FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE home89.face_receipts OWNER TO home89_owner;

CREATE FUNCTION public.moony121_face(operation text,p_sid text,p_version text,p_input jsonb,p_return text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $face$
DECLARE
  credential text:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-moony-home';
  actor uuid; item home89.face_results%ROWTYPE;
  test text:=p_input->>'testId'; kind text:=p_input->>'resultType'; label text:=p_input->>'displayName';
  ticket uuid; answer jsonb;
BEGIN
  IF length(credential) IS DISTINCT FROM 43 OR NOT EXISTS (
    SELECT FROM home89.gateway_secret WHERE singleton AND digest=sha256(convert_to(credential,'UTF8'))
  ) THEN RAISE insufficient_privilege; END IF;
  -- Do not use a browser-supplied UID. Lock through logout and profile changes.
  SELECT uid INTO actor FROM home89.active
    WHERE sid=p_sid AND version=p_version AND attempt IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR
    (p_return IS NOT NULL AND operation IS DISTINCT FROM 'save') THEN RAISE invalid_parameter_value; END IF;
  IF operation='list' THEN
    IF p_input<>'{}'::jsonb THEN RAISE invalid_parameter_value; END IF;
    SELECT jsonb_agg(jsonb_build_object('testId',test_id,'completionId',completion_id,
      'resultType',result_type,'displayName',display_name,'savedAt',saved_at) ORDER BY test_id)
      INTO answer FROM home89.face_results WHERE uid=actor AND saved_at IS NOT NULL;
    RETURN jsonb_build_object('results',coalesce(answer,'[]'::jsonb));
  END IF;
  IF test IS NULL OR test NOT IN ('kpopface','sanggyeonrye-test') OR
     (p_input->>'completionId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') IS NOT TRUE
     THEN RAISE invalid_parameter_value; END IF;
  ticket:=(p_input->>'completionId')::uuid;
  IF operation='delete' THEN
    IF p_input-ARRAY['testId','completionId']<>'{}'::jsonb THEN RAISE invalid_parameter_value; END IF;
    -- Match the displayed completion so a delayed delete cannot remove a
    -- newer result. Retain its key to make repeated deletes idempotent.
    UPDATE home89.face_results SET result_type=NULL,display_name=NULL,saved_at=NULL
      WHERE uid=actor AND test_id=test AND completion_id=ticket;
    IF NOT FOUND THEN RAISE EXCEPTION USING errcode='PT409'; END IF;
    RETURN jsonb_build_object('status','deleted');
  END IF;
  IF operation IS DISTINCT FROM 'save' OR
     p_input-ARRAY['testId','completionId','resultType','displayName']<>'{}'::jsonb OR
     (CASE WHEN test='sanggyeonrye-test' THEN
        (kind='freepass' AND label IN ('프리패스상','Free Pass Type','フリーパス相','通行证相','Tướng Đỗ Ngay','Tipe Lolos')) OR
        (kind='reject' AND label IN ('문전박대상','Rejected Type','門前払い相','拒之门外相','Tướng Bị Từ Chối','Tipe Ditolak'))
      ELSE kind IN ('sm','jyp','yg') AND label IN (
        upper(kind)||'얼굴상', upper(kind)||' Face Type', upper(kind)||' Gesichtstyp', 'Tipo de Rostro de '||upper(kind),
        'Type de Visage '||(CASE WHEN kind='sm' THEN '' ELSE 'de ' END)||upper(kind), 'Tipe Wajah '||upper(kind),
        upper(kind)||'の顔タイプ', upper(kind)||' Gezichtstype', 'Typ Twarzy '||upper(kind), 'Tipo de Rosto '||upper(kind),
        'Тип лица '||upper(kind),upper(kind)||' Yüz Tipi','Тип обличчя '||upper(kind),'Kiểu Mặt của '||upper(kind),
        upper(kind)||'脸型') OR (kind='yg' AND label IN ('YG顔タイプ','YG Тип обличчя','Type de Visage YG',
          'Tipo de Rostro YG','Kiểu Mặt YG'))
      END) IS NOT TRUE THEN RAISE invalid_parameter_value; END IF;

  -- The gateway derives this private key from the verified login attempt,
  -- session and version. Claim and write commit together. Replays of the same
  -- completion are safe even when the first HTTP response was lost.
  IF p_return IS NOT NULL THEN
    UPDATE home89.flow SET challenge=jsonb_build_object('face',ticket),started=clock_timestamp()
      WHERE id=p_return AND id LIKE 'sgt:%' AND attempt='return' AND sid IS NULL AND expires>clock_timestamp()
        AND (challenge IS NULL OR challenge=jsonb_build_object('face',ticket));
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  END IF;
  -- The UUID identifies a completion; its client clock never determines order.
  -- The unique receipt admits one writer per ID. The upsert serializes those
  -- first writes on the account/test row. Both changes roll back together.
  INSERT INTO home89.face_receipts(uid,test_id,completion_id) VALUES(actor,test,ticket)
    ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO home89.face_results(uid,test_id,completion_id,result_type,display_name,saved_at)
      VALUES(actor,test,ticket,kind,label,clock_timestamp())
      ON CONFLICT(uid,test_id) DO UPDATE SET
        completion_id=ticket,result_type=kind,display_name=label,saved_at=clock_timestamp()
      RETURNING * INTO item;
  ELSE
    SELECT * INTO item FROM home89.face_results WHERE uid=actor AND test_id=test FOR SHARE;
    IF NOT FOUND OR item.completion_id<>ticket OR item.saved_at IS NULL THEN
      RETURN '{"status":"stale"}'::jsonb;
    END IF;
    IF item.result_type<>kind OR item.display_name<>label THEN RAISE invalid_parameter_value; END IF;
  END IF;
  RETURN jsonb_build_object('status','saved','savedAt',item.saved_at);
END $face$;
REVOKE ALL ON FUNCTION public.moony121_face(text,text,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.moony121_face(text,text,text,jsonb,text) TO anon;
GRANT SELECT ON home89.gateway_secret TO home89_owner;
GRANT CREATE ON SCHEMA public TO home89_owner;
ALTER FUNCTION public.moony121_face(text,text,text,jsonb,text) OWNER TO home89_owner;
REVOKE CREATE ON SCHEMA public FROM home89_owner;
NOTIFY pgrst,'reload schema';
COMMIT;
