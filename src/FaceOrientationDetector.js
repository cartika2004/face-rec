import React, { useState, useRef, useEffect, useCallback } from 'react';
import { FaceLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";
import './FaceOrientationDetector.css';

const initialLivenessState = {
    steps: ['Toleh Kiri', 'Toleh Kanan', 'Lihat Atas'],
    stepIndex: 0,
    instruction: "Verifikasi: Toleh Kiri",
    completed: false, 
    isStepCompleted: false, 
};

const FaceOrientationDetector = () => {
    const [status, setStatus] = useState('Memuat Model AI...');
    const [directionOutput, setDirectionOutput] = useState('-');
    const [isModalVisible, setIsModalVisible] = useState(false);
    const [modalInfo, setModalInfo] = useState({ title: '', text: '' });
    const [countdown, setCountdown] = useState(30);
    const [livenessState, setLivenessState] = useState(initialLivenessState);

    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const requestAnimationRef = useRef(null);
    const faceLandmarkerRef = useRef(null);
    const drawingUtilsRef = useRef(null);
    const errorStateRef = useRef(null);
    const timersRef = useRef({ stepDelay: null, countdown: null, hideModal: null });
    const lastImageDataRef = useRef(null);
    const noFaceFrameCountRef = useRef(0);
    
    const stateRef = useRef({ livenessState });
    useEffect(() => {
        stateRef.current = { livenessState };
    }, [livenessState]);

    // Konstanta
    const MOTION_SENSITIVITY = 20;
    const MOTION_THRESHOLD_PERCENT = 3.0;
    const LOW_LIGHT_FRAME_THRESHOLD = 15;
    const BRIGHTNESS_THRESHOLD = 110;
    const COUNTDOWN_FROM = 30;
    const YAW_THRESHOLD = 0.08; 
    const PITCH_THRESHOLD_UP = -0.01;
    const PITCH_THRESHOLD_DOWN = 0.06;
    const NO_FACE_FRAME_THRESHOLD = 15;

    const hideModal = useCallback(() => {
        if (!errorStateRef.current) return;
        errorStateRef.current = null;
        setIsModalVisible(false);
        clearInterval(timersRef.current.countdown);
    }, []);

    const showModal = useCallback((type) => {
        if ((type === 'no_face' || type === 'multiple_faces') && !stateRef.current.livenessState.completed) {
            setLivenessState(initialLivenessState);
        }

        clearTimeout(timersRef.current.stepDelay);
        if (errorStateRef.current === type) return;
        errorStateRef.current = type;
        let newModalInfo = { title: '', text: '' };
        switch(type) {
            case 'low_light': newModalInfo = { title: "Pencahayaan Redup!", text: "Wajah dan lingkungan tidak terlihat jelas. Pastikan ruangan memiliki pencahayaan yang baik." }; break;
            case 'no_face': newModalInfo = { title: "Wajah Tidak Terdeteksi!", text: "Pastikan wajah Anda terlihat jelas di depan kamera." }; break;
            case 'multiple_faces': newModalInfo = { title: "Beberapa Wajah Terdeteksi!", text: "Pastikan hanya wajah Anda yang terlihat." }; break;
            case 'motion_detected': newModalInfo = { title: "Gerakan Terdeteksi!", text: "Sistem mendeteksi ada gerakan signifikan, harap diam." }; break;
            default: break;
        }
        setModalInfo(newModalInfo);
        setIsModalVisible(true);
        if (type === 'motion_detected' || type === 'no_face' || type === 'multiple_faces') {
            setCountdown(COUNTDOWN_FROM);
            clearInterval(timersRef.current.countdown);
            timersRef.current.countdown = setInterval(() => {
                setCountdown(prev => {
                    if (prev <= 1) {
                        clearInterval(timersRef.current.countdown);
                        window.location.reload();
                        return 0;
                    }
                    return prev - 1;
                });
            }, 1000);
        }
    }, []); 

    const handleCloseModal = () => { hideModal(); };

    const predictWebcam = useCallback(async () => {
        requestAnimationRef.current = window.requestAnimationFrame(predictWebcam);
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !faceLandmarkerRef.current || video.readyState < 4) return;

        const canvasCtx = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvasCtx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        const faceResults = await faceLandmarkerRef.current.detectForVideo(video, performance.now());
        
        if (faceResults.faceLandmarks.length !== 1) {
            if (faceResults.faceLandmarks.length > 1) {
                showModal('multiple_faces');
            } else {
                noFaceFrameCountRef.current++;
                if (noFaceFrameCountRef.current > NO_FACE_FRAME_THRESHOLD) {
                    showModal('no_face');
                } else {
                    setStatus("Wajah tidak terlihat...");
                }
            }
            return;
        }
        
        noFaceFrameCountRef.current = 0;
        const landmarks = faceResults.faceLandmarks[0];

        // **FIX**: Baris ini dinonaktifkan agar jaring-jaring wajah tidak digambar
        // drawingUtilsRef.current.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });

        if (!stateRef.current.livenessState.completed) {
            const { steps, stepIndex, isStepCompleted } = stateRef.current.livenessState;
            if (isStepCompleted) {
                setStatus(`Bagus! Kembali ke tengah...`);
                return;
            }
            const currentStep = steps[stepIndex];
            setStatus(`Verifikasi: ${currentStep}`);
            setDirectionOutput('--');
            const nose_tip = landmarks[1];
            const eye_center_x = (landmarks[133].x + landmarks[362].x) / 2;
            const face_width = Math.abs(landmarks[234].x - landmarks[454].x);
            const horizontal_delta = (nose_tip.x - eye_center_x) / face_width;
            const eye_center_y = (landmarks[145].y + landmarks[374].y) / 2;
            const face_height = Math.abs(landmarks[10].y - landmarks[152].y);
            const vertical_delta = (nose_tip.y - eye_center_y) / face_height;
            let poseDetected = false;
            switch(currentStep) {
                case 'Toleh Kiri': if (horizontal_delta > YAW_THRESHOLD) poseDetected = true; break;
                case 'Toleh Kanan': if (horizontal_delta < -YAW_THRESHOLD) poseDetected = true; break;
                case 'Lihat Atas': if (vertical_delta < PITCH_THRESHOLD_UP) poseDetected = true; break;
                case 'Lihat Bawah': if (vertical_delta > PITCH_THRESHOLD_DOWN) poseDetected = true; break;
                default: break;
            }
            if (poseDetected) {
                setLivenessState(prev => ({ ...prev, isStepCompleted: true }));
                timersRef.current.stepDelay = setTimeout(() => {
                    const nextStepIndex = stateRef.current.livenessState.stepIndex + 1;
                    if (nextStepIndex >= steps.length) {
                        setLivenessState(prev => ({ ...prev, completed: true, isStepCompleted: false }));
                    } else {
                        setLivenessState(prev => ({ ...prev, stepIndex: nextStepIndex, instruction: `Verifikasi: ${steps[nextStepIndex]}`, isStepCompleted: false, }));
                    }
                }, 750);
            }
        } else {
            // --- TAHAP OPERASI NORMAL ---
            const currentImageData = canvasCtx.getImageData(0, 0, canvas.width, canvas.height);
            let motionDetected = false;
            if (lastImageDataRef.current) {
                let changedPixels = 0;
                const totalPixels = currentImageData.data.length / 4;
                for (let i = 0; i < currentImageData.data.length; i += 4) {
                    const currentGray = (currentImageData.data[i] + currentImageData.data[i+1] + currentImageData.data[i+2]) / 3;
                    const lastGray = (lastImageDataRef.current.data[i] + lastImageDataRef.current.data[i+1] + lastImageDataRef.current.data[i+2]) / 3;
                    if (Math.abs(currentGray - lastGray) > MOTION_SENSITIVITY) changedPixels++;
                }
                if ((changedPixels / totalPixels) * 100 > MOTION_THRESHOLD_PERCENT) motionDetected = true;
            }
            lastImageDataRef.current = currentImageData;
            const averageBrightness = ((data) => {
                let sum = 0;
                for (let i = 0; i < data.length; i += 4) sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
                return sum / (data.length / 4);
            })(currentImageData.data);
            const isLowLight = averageBrightness < BRIGHTNESS_THRESHOLD;

            if (motionDetected) {
                clearTimeout(timersRef.current.hideModal);
                timersRef.current.hideModal = null;
                showModal('motion_detected');
            } else if (isLowLight) {
                showModal('low_light');
            } else {
                if (errorStateRef.current === 'motion_detected') {
                    if (!timersRef.current.hideModal) {
                        timersRef.current.hideModal = setTimeout(() => {
                            hideModal();
                            timersRef.current.hideModal = null;
                        }, 2000);
                    }
                } else if (errorStateRef.current) {
                    hideModal();
                }
                
                if (!errorStateRef.current) {
                    setStatus("Kondisi Aman");
                    setDirectionOutput('BAIK');
                }
            }
        }
    }, [showModal, hideModal]);

    useEffect(() => {
        const videoElement = videoRef.current;
        const animationFrameId = requestAnimationRef;

        const setup = async () => {
            try {
                const filesetResolver = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm");
                faceLandmarkerRef.current = await FaceLandmarker.createFromOptions(filesetResolver, {
                    baseOptions: {
                        modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
                        delegate: "GPU"
                    }, 
                    runningMode: "VIDEO", 
                    numFaces: 2,
                });
                
                const canvasCtx = canvasRef.current.getContext("2d");
                if (canvasCtx) drawingUtilsRef.current = new DrawingUtils(canvasCtx);
                
                setStatus("Model Siap, memulai kamera...");

                const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                if (videoElement) {
                    videoElement.srcObject = stream;
                    videoElement.onloadeddata = () => {
                        animationFrameId.current = requestAnimationFrame(predictWebcam);
                    };
                }
            } catch (error) {
                console.error("Gagal memuat MediaPipe atau Kamera:", error);
                setModalInfo({ title: "Kesalahan Inisialisasi", text: "Gagal memulai kamera atau model AI." });
                setIsModalVisible(true);
            }
        };

        setup(); 

        return () => {
            if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
            if (videoElement && videoElement.srcObject) {
                videoElement.srcObject.getTracks().forEach(track => track.stop());
            }
            clearTimeout(timersRef.current.stepDelay);
            clearInterval(timersRef.current.countdown);
            clearTimeout(timersRef.current.hideModal);
        };
    }, [predictWebcam]);

    return (
        <>
            <h1>Deteksi Orientasi Wajah</h1>
            <div className="container">
                <video id="webcam" ref={videoRef} autoPlay playsInline></video>
                <canvas id="output_canvas" ref={canvasRef}></canvas>
            </div>
            <div id="status-box">
                <p id="status">{status}</p>
                <p id="direction-output">
                    Posisi Wajah: {directionOutput === 'BAIK' ? <span style={{ color: '#6BCB77' }}>BAIK</span> : directionOutput}
                </p> 
            </div>
            {isModalVisible && (
                 <div id="modal-overlay">
                    <div id="modal-content">
                        <h1 id="modal-title">{modalInfo.title}</h1>
                        <p id="modal-text">{modalInfo.text}</p>
                        {(modalInfo.title === "Gerakan Terdeteksi!" || modalInfo.title.includes("Wajah")) &&
                          <>
                            <p>Anda akan keluar jika kondisi tidak membaik dalam:</p>
                            <div id="countdown-timer">
                                <span id="countdown-icon">⏱️</span>
                                <span id="countdown-seconds">{countdown}</span> detik
                            </div>
                          </>
                        }
                        <button id="modal-close-btn" onClick={handleCloseModal}>Oke</button>
                    </div>
                </div>
            )}
        </>
    );
};

export default FaceOrientationDetector;