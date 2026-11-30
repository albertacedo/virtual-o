using UnityEngine;

namespace VirtualO
{
    /// <summary>
    /// Minimal first-person walker: WASD, mouse look, gravity and jump, with the speed and
    /// blocking read from the bundle's terrain class under the player.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class FirstPersonWalker : MonoBehaviour
    {
        public BundleWorld world;
        public Camera view;
        public float mouseSensitivity = 2f;
        public float gravity = -20f;
        public float jumpHeight = 0.9f;
        public float fallbackSpeed = 4.5f;
        public float probeDistance = 0.7f;
        public float startYaw = 180f;

        CharacterController controller;
        float yaw;
        float pitch;
        float verticalSpeed;
        bool cursorLocked = true;

        void Awake() => controller = GetComponent<CharacterController>();

        void Start()
        {
            yaw = startYaw;
            SetCursorLocked(true);
            if (world != null) world.Cache();
        }

        void Update()
        {
            if (Input.GetKeyDown(KeyCode.Escape)) SetCursorLocked(!cursorLocked);
            if (cursorLocked)
            {
                yaw += Input.GetAxis("Mouse X") * mouseSensitivity;
                pitch = Mathf.Clamp(pitch - Input.GetAxis("Mouse Y") * mouseSensitivity, -85f, 85f);
            }
            transform.rotation = Quaternion.Euler(0f, yaw, 0f);
            if (view != null) view.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);

            var input = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical"));
            if (input.sqrMagnitude > 1f) input.Normalize();
            var direction = transform.forward * input.y + transform.right * input.x;

            var speed = SpeedAt(transform.position);
            var target = transform.position + direction.normalized * probeDistance;
            if (speed > 0f && !IsWalkable(target)) speed = 0f;

            if (controller.isGrounded)
            {
                if (verticalSpeed < 0f) verticalSpeed = -2f;
                if (Input.GetButtonDown("Jump")) verticalSpeed = Mathf.Sqrt(jumpHeight * -2f * gravity);
            }
            else
            {
                verticalSpeed += gravity * Time.deltaTime;
            }

            var motion = direction * (speed * Time.deltaTime) + Vector3.up * (verticalSpeed * Time.deltaTime);
            controller.Move(motion);
        }

        float SpeedAt(Vector3 position)
        {
            if (world == null) return fallbackSpeed;
            var rule = TerrainClassRules.For(world.ClassNameAt(position));
            return rule.Blocked ? 0f : rule.Speed;
        }

        bool IsWalkable(Vector3 position) => world == null || world.IsWalkable(position);

        void SetCursorLocked(bool locked)
        {
            cursorLocked = locked;
            Cursor.lockState = locked ? CursorLockMode.Locked : CursorLockMode.None;
            Cursor.visible = !locked;
        }
    }
}
